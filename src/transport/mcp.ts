import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Logger } from 'pino';

import type { AppConfig } from '../config/index.js';
import { MCP_SERVER_NAME, MCP_SERVER_VERSION } from '../contracts/constants.js';
import {
  asScultaConnectorError,
  isScultaConnectorError,
  ScultaConnectorError,
  toErrorBody,
} from '../contracts/errors.js';
import { evalInputSchema, exportInputSchema, inspectInputSchema, TOOL_DEFINITIONS } from '../contracts/schemas.js';
import { canonicalJson, sha256Hex } from '../core/canonical-json.js';
import type {
  ArtifactServicePort,
  AuditLogger,
  EvalServicePort,
  ExportServicePort,
  InspectServicePort,
} from '../core/ports.js';
import type { Metrics } from '../observability/metrics.js';
import { traceToolCall } from '../observability/tracing.js';
import { authenticateUser } from './auth.js';
import { registerHealthRoutes } from './health.js';
import { evalToJson, exportToJson, inspectToJson } from './mappers.js';
import { currentPublicBaseUrl, currentUserId, requestContext } from './request-context.js';
import { mcpToolResult, wireBytes } from './response-budget.js';

const HTTP_BODY_LIMIT_BYTES = 1_048_576;

export interface McpServices {
  evalService: EvalServicePort;
  inspectService: InspectServicePort;
  exportService: ExportServicePort;
  artifactService: ArtifactServicePort;
}

export interface McpAppOptions {
  config: AppConfig;
  logger: Logger;
  metrics: Metrics;
  audit: AuditLogger;
  services: McpServices;
  isReady: () => Promise<boolean>;
  https?: { key: Buffer; cert: Buffer };
}

type ToolDefinition = (typeof TOOL_DEFINITIONS)[number];

/** 按名称取工具定义，避免依赖数组下标顺序。 */
function toolDefinition(name: ToolDefinition['name']): ToolDefinition {
  const definition = TOOL_DEFINITIONS.find((item) => item.name === name);
  if (!definition) {
    throw new Error(`缺少 MCP 工具定义：${name}`);
  }
  return definition;
}

function toolFailure(error: unknown): {
  isError: true;
  content: Array<{ type: 'text'; text: string }>;
  structuredContent: Record<string, unknown>;
} {
  const mapped = asScultaConnectorError(error);
  return {
    isError: true,
    content: [{ type: 'text', text: `${mapped.code}: ${mapped.message}` }],
    structuredContent: { ...toErrorBody(mapped) },
  };
}

/**
 * 单次工具调用预算：超时后先 Abort 下游请求，再返回可重试错误，避免请求无限挂起与 CPU 继续消耗。
 */
function runWithDeadline<T>(operation: (signal: AbortSignal) => Promise<T>, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new ScultaConnectorError('UPSTREAM_ERROR', `工具调用超时（${timeoutMs}ms），请稍后重试`));
    }, timeoutMs);
    timer.unref();
  });
  return Promise.race([operation(controller.signal), timeout]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  });
}

function createMcpServer(options: McpAppOptions): McpServer {
  const server = new McpServer({ name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION });
  const { services, metrics, audit, logger } = options;

  const execute = async <T>(
    tool: string,
    args: unknown,
    action: (signal: AbortSignal) => Promise<T>,
    map: (value: T) => Record<string, unknown>,
  ) => {
    const startedAt = Date.now();
    const userId = currentUserId();
    const argsDigest = sha256Hex(canonicalJson(args));
    const maxResponseBytes = options.config.mcp.maxResponseBytes;
    try {
      // 先校验请求大小，避免把超大请求发往下游后才因响应超限报错。
      if (Buffer.byteLength(JSON.stringify(args), 'utf8') > maxResponseBytes) {
        throw new ScultaConnectorError(
          'VALIDATION_ERROR',
          `请求参数超出大小预算（${maxResponseBytes} 字节），请缩小请求`,
          { details: { max_response_bytes: maxResponseBytes } },
        );
      }
      const result = await traceToolCall(tool, () =>
        runWithDeadline((signal) => action(signal), options.config.mcp.callTimeoutMs),
      );
      const payload = map(result);
      // 统一响应预算：按实际 MCP 报文（content.text + structuredContent）计量。
      const response = mcpToolResult(payload);
      if (wireBytes(response) > maxResponseBytes) {
        throw new ScultaConnectorError(
          'VALIDATION_ERROR',
          `响应超出大小预算（${maxResponseBytes} 字节），请缩小脚本范围或减少部件数量`,
          { details: { max_response_bytes: maxResponseBytes } },
        );
      }
      metrics.toolCall(tool, 'success');
      metrics.observeTool(tool, (Date.now() - startedAt) / 1_000);
      await audit.log('sculta_tool_call', {
        user_id: userId,
        tool,
        args_digest: argsDigest,
        result: 'success',
        duration_ms: Date.now() - startedAt,
      });
      return response;
    } catch (error) {
      metrics.toolCall(tool, 'error');
      metrics.observeTool(tool, (Date.now() - startedAt) / 1_000);
      await audit.log('sculta_tool_call', {
        user_id: userId,
        tool,
        args_digest: argsDigest,
        result: 'error',
        reason: isScultaConnectorError(error) ? error.code : 'CONNECTOR_UNAVAILABLE',
        duration_ms: Date.now() - startedAt,
      });
      if (isScultaConnectorError(error)) {
        if (error.code === 'RATE_LIMITED') {
          metrics.rateLimit('tool');
        }
      } else {
        logger.error({ err: error, tool }, 'MCP 工具执行失败');
      }
      return toolFailure(error);
    }
  };

  server.registerTool(
    'eval',
    {
      description: toolDefinition('eval').description,
      inputSchema: evalInputSchema,
      annotations: toolDefinition('eval').annotations,
    },
    async (args) =>
      execute(
        'eval',
        args,
        (signal) =>
          services.evalService.eval(
            currentUserId(),
            { code: args.code, strict: args.strict, unit: args.unit, part: args.part },
            { signal },
          ),
        evalToJson,
      ),
  );

  server.registerTool(
    'inspect',
    {
      description: toolDefinition('inspect').description,
      inputSchema: inspectInputSchema,
      annotations: toolDefinition('inspect').annotations,
    },
    async (args) =>
      execute(
        'inspect',
        args,
        (signal) => services.inspectService.inspect({ topic: args.topic }, { signal }),
        inspectToJson,
      ),
  );

  server.registerTool(
    'export',
    {
      description: toolDefinition('export').description,
      inputSchema: exportInputSchema,
      annotations: toolDefinition('export').annotations,
    },
    async (args) =>
      execute(
        'export',
        args,
        (signal) =>
          services.exportService.export(
            currentUserId(),
            {
              code: args.code,
              strict: args.strict,
              unit: args.unit,
              part: args.part,
              format: args.format,
              size: args.size,
            },
            { publicBaseUrl: currentPublicBaseUrl(), signal },
          ),
        (result) => {
          metrics.artifact(result.format);
          return exportToJson(result);
        },
      ),
  );

  return server;
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** 产物下载基址优先取显式配置，否则按请求 Host 与 X-Forwarded-Proto 推导。 */
function resolvePublicBaseUrl(req: FastifyRequest, config: AppConfig): string {
  if (config.artifact.publicBaseUrl) {
    return config.artifact.publicBaseUrl.replace(/\/+$/, '');
  }
  const forwardedProto = headerValue(req.headers['x-forwarded-proto']);
  const proto = forwardedProto?.split(',')[0]?.trim() || 'https';
  const host = headerValue(req.headers.host) ?? `${config.mcp.host}:${config.mcp.port}`;
  return `${proto}://${host}`;
}

export async function createMcpApp(options: McpAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: false,
    bodyLimit: HTTP_BODY_LIMIT_BYTES,
    // Fastify 通过 https 选项创建 TLS server；传入自定义 server 会被忽略。
    ...(options.https ? { https: options.https } : {}),
  });

  app.setErrorHandler((error, _req, reply) => {
    const mapped = isScultaConnectorError(error)
      ? error
      : new ScultaConnectorError('CONNECTOR_UNAVAILABLE', '服务暂时不可用，请稍后重试', { cause: error });
    if (!isScultaConnectorError(error)) {
      options.logger.error({ err: error }, 'MCP 请求失败');
    }
    if (mapped.code === 'AUTH_INVALID') {
      options.metrics.authInvalid();
    }
    return reply.code(mapped.httpStatus).send(toErrorBody(mapped));
  });

  registerHealthRoutes(app, {
    isReady: options.isReady,
    metrics: options.metrics,
    metricsEnabled: options.config.metricsEnabled,
  });

  app.post('/mcp', async (req, reply) => {
    const claims = await authenticateUser(req, options.config);
    reply.hijack();

    const server = createMcpServer(options);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    reply.raw.on('close', () => {
      void transport.close();
      void server.close();
    });

    const publicBaseUrl = resolvePublicBaseUrl(req, options.config);
    try {
      await server.connect(transport);
      await requestContext.run({ userId: claims.userId, jti: claims.jti, publicBaseUrl }, async () => {
        await transport.handleRequest(req.raw, reply.raw, req.body);
      });
    } catch (error) {
      options.logger.error({ err: error }, 'MCP 请求处理失败');
      if (!reply.raw.headersSent) {
        reply.raw.statusCode = 500;
        reply.raw.setHeader('content-type', 'application/json');
        reply.raw.end(
          JSON.stringify({
            jsonrpc: '2.0',
            error: { code: -32603, message: 'Internal server error' },
            id: null,
          }),
        );
      }
    }
  });

  app.get('/artifacts/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const query = req.query as { exp?: unknown; sig?: unknown };
    const expRaw = typeof query.exp === 'string' ? query.exp : undefined;
    const sig = typeof query.sig === 'string' ? query.sig : '';
    const exp = expRaw === undefined ? Number.NaN : Number(expRaw);
    try {
      const download = await options.services.artifactService.download(id, exp, sig);
      await options.audit.log('sculta_artifact_downloaded', {
        user_id: download.userId,
        artifact_id: download.artifactId,
      });
      reply.header('content-type', download.contentType);
      reply.header('content-disposition', `attachment; filename="${download.filename}"`);
      reply.header('cache-control', 'private, no-store');
      return reply.send(download.bytes);
    } catch (error) {
      if (isScultaConnectorError(error) && error.code === 'ARTIFACT_NOT_FOUND') {
        return reply.code(404).send(toErrorBody(error));
      }
      throw error;
    }
  });

  const methodNotAllowed = async (_req: FastifyRequest, reply: FastifyReply) =>
    reply.code(405).send({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed.' },
      id: null,
    });

  app.get('/mcp', methodNotAllowed);
  app.delete('/mcp', methodNotAllowed);

  return app;
}
