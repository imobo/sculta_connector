import { SpanStatusCode, trace } from '@opentelemetry/api';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { UndiciInstrumentation } from '@opentelemetry/instrumentation-undici';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions';
import type { Logger } from 'pino';

const TRACER_NAME = 'sculta-connector';

export interface TracingOptions {
  enabled: boolean;
  endpoint?: string;
  serviceName: string;
}

export interface TracingHandle {
  shutdown: () => Promise<void>;
}

/**
 * OTLP/HTTP 导出地址：`OTEL_EXPORTER_OTLP_ENDPOINT` 按 OTel 语义是 base 端点，
 * exporter 不会自动补 `/v1/traces`，必须在此拼出完整信号路径。
 */
export function resolveTraceUrl(endpoint: string): string {
  const base = endpoint.replace(/\/+$/, '');
  return base.endsWith('/v1/traces') ? base : `${base}/v1/traces`;
}

/**
 * 启动 OpenTelemetry：OTLP/HTTP 导出 + HTTP 自动埋点（入站监听与 sculta-server 出站请求）。
 * 未启用时返回空句柄；已启用但缺少 endpoint 由配置层 fail-closed 拦截。
 */
export function startTracing(options: TracingOptions, logger: Logger): TracingHandle {
  if (!options.enabled) {
    return { shutdown: async () => undefined };
  }
  if (!options.endpoint) {
    throw new Error('OTEL_ENABLED=true 时必须配置 OTEL_EXPORTER_OTLP_ENDPOINT');
  }
  const sdk = new NodeSDK({
    resource: resourceFromAttributes({ [ATTR_SERVICE_NAME]: options.serviceName }),
    traceExporter: new OTLPTraceExporter({ url: resolveTraceUrl(options.endpoint) }),
    instrumentations: [new HttpInstrumentation(), new UndiciInstrumentation()],
  });
  sdk.start();
  logger.info({ otlp_endpoint: options.endpoint, service_name: options.serviceName }, 'OpenTelemetry tracing 已启用');
  return {
    shutdown: async () => {
      try {
        await sdk.shutdown();
      } catch (error) {
        // 停机阶段的导出失败只记录错误，不能阻止进程退出。
        logger.error({ err: error }, 'OpenTelemetry 关闭失败');
      }
    },
  };
}

/**
 * 为单次 MCP 工具调用创建 span；SDK 未启用时 @opentelemetry/api 自动降级为 no-op。
 */
export async function traceToolCall<T>(tool: string, operation: () => Promise<T>): Promise<T> {
  const tracer = trace.getTracer(TRACER_NAME);
  return tracer.startActiveSpan(`mcp.tool ${tool}`, async (span) => {
    span.setAttribute('mcp.tool.name', tool);
    try {
      return await operation();
    } catch (error) {
      span.recordException(error instanceof Error ? error : String(error));
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally {
      span.end();
    }
  });
}
