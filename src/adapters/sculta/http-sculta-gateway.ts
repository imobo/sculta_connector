import type { Logger } from 'pino';
import { z } from 'zod';

import { ScultaConnectorError } from '../../contracts/errors.js';
import type {
  ScultaBinaryInvariants,
  ScultaBinaryResult,
  ScultaEvalBinaryRequest,
  ScultaEvalJsonRequest,
  ScultaHealth,
  ScultaObservation,
  ScultaSpecTopic,
} from '../../contracts/types.js';
import type { GatewayCallOptions, ScultaGateway } from '../../core/ports.js';
import { sanitizeSingleLine, truncateText } from '../../core/sanitize.js';

const MAX_UPSTREAM_ERROR_CHARS = 2_048;

const observationSchema = z.object({
  ok: z.boolean(),
  boolean_approximate: z.boolean().optional(),
  elapsed_ms: z.number(),
  text: z.string(),
  parts: z.record(z.string(), z.record(z.string(), z.unknown())),
  diff: z.string(),
  warnings: z.array(z.string()),
});

const healthSchema = z.object({
  status: z.string(),
  version: z.string().optional(),
  workers: z.number().int().optional(),
});

export interface HttpScultaGatewayOptions {
  baseUrl: string;
  requestTimeoutMs: number;
  /** 上游 JSON/规范文本的读取上限（按 Content-Length 预检），避免大响应进入内存后才被预算拦截。 */
  maxResponseBytes?: number;
  /** 二进制导出产物的读取上限（按 Content-Length 预检 + 读后兜底）。 */
  maxBinaryBytes?: number;
  logger?: Pick<Logger, 'warn'>;
}

function extractUpstreamError(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && 'error' in parsed) {
      const value = (parsed as { error?: unknown }).error;
      if (typeof value === 'string') {
        return sanitizeSingleLine(value);
      }
    }
  } catch {
    // 非 JSON 错误体按纯文本处理
  }
  return sanitizeSingleLine(raw);
}

function parseIntegerHeader(headers: Headers, name: string): number {
  const raw = headers.get(name);
  if (raw === null) {
    throw new ScultaConnectorError('UPSTREAM_ERROR', `sculta-server 缺少响应头 ${name}`);
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new ScultaConnectorError('UPSTREAM_ERROR', `sculta-server 响应头 ${name} 非法`);
  }
  return value;
}

function parseBinaryInvariants(headers: Headers): ScultaBinaryInvariants {
  const watertightRaw = headers.get('x-sculta-watertight');
  if (watertightRaw !== 'true' && watertightRaw !== 'false') {
    throw new ScultaConnectorError('UPSTREAM_ERROR', 'sculta-server 缺少或非法响应头 x-sculta-watertight');
  }
  const execMsRaw = headers.get('x-sculta-exec-ms');
  const execMs = execMsRaw === null ? 0 : Number(execMsRaw);
  if (!Number.isFinite(execMs) || execMs < 0) {
    throw new ScultaConnectorError('UPSTREAM_ERROR', 'sculta-server 响应头 x-sculta-exec-ms 非法');
  }
  return {
    watertight: watertightRaw === 'true',
    nonManifold: parseIntegerHeader(headers, 'x-sculta-nonmanifold'),
    verts: parseIntegerHeader(headers, 'x-sculta-verts'),
    faces: parseIntegerHeader(headers, 'x-sculta-faces'),
    execMs,
  };
}

/**
 * sculta-server HTTP 适配器：负责请求构造、AbortSignal 超时联动、上游错误映射与响应契约校验。
 * 不重试写请求；单次调用超时由 AbortController 主动中断下游连接。
 */
export class HttpScultaGateway implements ScultaGateway {
  private readonly baseUrl: string;

  constructor(private readonly options: HttpScultaGatewayOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
  }

  private async request(path: string, init: RequestInit, options?: GatewayCallOptions): Promise<Response> {
    const timeoutSignal = AbortSignal.timeout(this.options.requestTimeoutMs);
    const signal = options?.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal;
    try {
      return await fetch(`${this.baseUrl}${path}`, { ...init, signal });
    } catch (error) {
      if (options?.signal?.aborted) {
        throw new ScultaConnectorError('UPSTREAM_ERROR', '工具调用超时，已中止 sculta-server 请求', { cause: error });
      }
      if (timeoutSignal.aborted) {
        throw new ScultaConnectorError(
          'UPSTREAM_ERROR',
          `sculta-server 请求超时（${this.options.requestTimeoutMs}ms），请稍后重试`,
          { cause: error },
        );
      }
      throw new ScultaConnectorError('UPSTREAM_ERROR', 'sculta-server 不可用，请稍后重试', { cause: error });
    }
  }

  private async postEval(payload: Record<string, unknown>, options?: GatewayCallOptions): Promise<Response> {
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    return this.request(
      '/v1/eval',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': String(body.length),
        },
        body,
      },
      options,
    );
  }

  private async readText(response: Response): Promise<string> {
    try {
      return await response.text();
    } catch (error) {
      throw new ScultaConnectorError('UPSTREAM_ERROR', 'sculta-server 响应读取失败', { cause: error });
    }
  }

  private async readBytes(response: Response): Promise<Buffer> {
    try {
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      throw new ScultaConnectorError('UPSTREAM_ERROR', 'sculta-server 响应读取失败', { cause: error });
    }
  }

  private async readJson(response: Response): Promise<unknown> {
    const text = await this.readText(response);
    try {
      return JSON.parse(text);
    } catch {
      // 非 JSON 响应按契约不符处理，由调用方映射为 UPSTREAM_ERROR。
      return undefined;
    }
  }

  /** 在读取响应体前按 Content-Length 预检上限；缺少该头时由读取后的兜底检查负责。 */
  private async rejectIfContentLengthExceeds(
    response: Response,
    maxBytes: number | undefined,
    message: string,
    details: Record<string, unknown>,
  ): Promise<void> {
    if (maxBytes === undefined) {
      return;
    }
    const raw = response.headers.get('content-length');
    if (raw === null) {
      return;
    }
    const size = Number(raw);
    if (Number.isFinite(size) && size > maxBytes) {
      await response.body?.cancel();
      throw new ScultaConnectorError('VALIDATION_ERROR', message, { details });
    }
  }

  private async mapUpstreamError(response: Response, cause?: unknown): Promise<never> {
    let raw = '';
    try {
      raw = await response.text();
    } catch {
      // 错误体读取失败时按状态码兜底
    }
    const message = truncateText(extractUpstreamError(raw), MAX_UPSTREAM_ERROR_CHARS);
    if (response.status === 503) {
      throw new ScultaConnectorError('UPSTREAM_BUSY', 'sculta-server 繁忙，请稍后重试', {
        cause,
        details: { upstream_status: 503 },
      });
    }
    if (response.status === 422) {
      if (/maximum statement limit/i.test(message)) {
        throw new ScultaConnectorError(
          'SCRIPT_LIMIT_EXCEEDED',
          '脚本语句数超过 sculta-server 上限，请拆分到多次 eval 调用',
          { cause, details: { upstream_error: message } },
        );
      }
      if (/SCULTA_BOOLEAN_APPROXIMATE/i.test(message)) {
        throw new ScultaConnectorError(
          'SCRIPT_ERROR',
          '布尔运算结果近似，导出被拒绝；请先执行 eval 检查几何或调整布尔运算',
          { cause, details: { upstream_error: message } },
        );
      }
      throw new ScultaConnectorError('SCRIPT_ERROR', `脚本执行失败：${message || '未知错误'}`, {
        cause,
        details: { upstream_error: message },
      });
    }
    if (response.status === 413) {
      throw new ScultaConnectorError('VALIDATION_ERROR', '请求体超出 sculta-server 上限，请缩小脚本', {
        cause,
        details: { upstream_status: 413 },
      });
    }
    throw new ScultaConnectorError('UPSTREAM_ERROR', `sculta-server 返回异常状态（${response.status}），请稍后重试`, {
      cause,
      details: { upstream_status: response.status },
    });
  }

  async health(options?: GatewayCallOptions): Promise<ScultaHealth> {
    const response = await this.request('/health', { method: 'GET' }, options);
    if (!response.ok) {
      await response.body?.cancel();
      return { ok: false };
    }
    const parsed = healthSchema.safeParse(await this.readJson(response));
    if (!parsed.success) {
      return { ok: false };
    }
    return {
      ok: parsed.data.status === 'ok',
      version: parsed.data.version,
      workers: parsed.data.workers,
    };
  }

  async spec(topic: ScultaSpecTopic | undefined, options?: GatewayCallOptions): Promise<string> {
    const query = topic ? `?topic=${encodeURIComponent(topic)}` : '';
    const response = await this.request(`/spec${query}`, { method: 'GET' }, options);
    if (!response.ok) {
      await this.mapUpstreamError(response);
    }
    await this.rejectIfContentLengthExceeds(
      response,
      this.options.maxResponseBytes,
      `规范内容超出响应预算（${this.options.maxResponseBytes} 字节）`,
      { max_response_bytes: this.options.maxResponseBytes },
    );
    return this.readText(response);
  }

  async evalJson(request: ScultaEvalJsonRequest, options?: GatewayCallOptions): Promise<ScultaObservation> {
    const payload: Record<string, unknown> = {
      code: request.code,
      strict: request.strict,
      format: 'json',
    };
    if (request.unit !== undefined) {
      payload.unit = request.unit;
    }
    if (request.part !== undefined) {
      payload.part = request.part;
    }

    const response = await this.postEval(payload, options);
    if (!response.ok) {
      await this.mapUpstreamError(response);
    }
    await this.rejectIfContentLengthExceeds(
      response,
      this.options.maxResponseBytes,
      `上游观察结果超出响应预算（${this.options.maxResponseBytes} 字节）`,
      { max_response_bytes: this.options.maxResponseBytes },
    );
    const parsed = observationSchema.safeParse(await this.readJson(response));
    if (!parsed.success) {
      this.options.logger?.warn({ issues: parsed.error.issues }, 'sculta-server 观察结果不符合预期契约');
      throw new ScultaConnectorError('UPSTREAM_ERROR', 'sculta-server 返回格式与预期契约不一致', {
        details: { upstream_status: response.status },
      });
    }
    const data = parsed.data;
    return {
      ok: data.ok,
      booleanApproximate: data.boolean_approximate ?? false,
      elapsedMs: data.elapsed_ms,
      text: data.text,
      parts: data.parts,
      diff: data.diff,
      warnings: data.warnings,
    };
  }

  async evalBinary(request: ScultaEvalBinaryRequest, options?: GatewayCallOptions): Promise<ScultaBinaryResult> {
    const payload: Record<string, unknown> = {
      code: request.code,
      strict: request.strict,
      format: request.format,
    };
    if (request.unit !== undefined) {
      payload.unit = request.unit;
    }
    if (request.part !== undefined) {
      payload.part = request.part;
    }
    if (request.size !== undefined) {
      payload.size = request.size;
    }

    const response = await this.postEval(payload, options);
    if (!response.ok) {
      await this.mapUpstreamError(response);
    }
    await this.rejectIfContentLengthExceeds(
      response,
      this.options.maxBinaryBytes,
      `导出产物超出大小上限（${this.options.maxBinaryBytes} 字节），请降低模型复杂度或改用更紧凑的格式`,
      { max_artifact_bytes: this.options.maxBinaryBytes },
    );
    const bytes = await this.readBytes(response);
    if (this.options.maxBinaryBytes !== undefined && bytes.length > this.options.maxBinaryBytes) {
      throw new ScultaConnectorError(
        'VALIDATION_ERROR',
        `导出产物超出大小上限（${this.options.maxBinaryBytes} 字节），请降低模型复杂度或改用更紧凑的格式`,
        { details: { max_artifact_bytes: this.options.maxBinaryBytes } },
      );
    }
    return { bytes, invariants: parseBinaryInvariants(response.headers) };
  }
}
