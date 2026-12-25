export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'AUTH_INVALID',
  'ARTIFACT_NOT_FOUND',
  'SCRIPT_ERROR',
  'SCRIPT_LIMIT_EXCEEDED',
  'RATE_LIMITED',
  'UPSTREAM_BUSY',
  'UPSTREAM_ERROR',
  'CONNECTOR_UNAVAILABLE',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

const HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  AUTH_INVALID: 401,
  ARTIFACT_NOT_FOUND: 404,
  SCRIPT_ERROR: 422,
  SCRIPT_LIMIT_EXCEEDED: 422,
  RATE_LIMITED: 429,
  UPSTREAM_BUSY: 503,
  UPSTREAM_ERROR: 502,
  CONNECTOR_UNAVAILABLE: 503,
};

const RETRYABLE: Record<ErrorCode, boolean> = {
  VALIDATION_ERROR: false,
  AUTH_INVALID: false,
  ARTIFACT_NOT_FOUND: false,
  SCRIPT_ERROR: false,
  SCRIPT_LIMIT_EXCEEDED: false,
  RATE_LIMITED: true,
  UPSTREAM_BUSY: true,
  UPSTREAM_ERROR: true,
  CONNECTOR_UNAVAILABLE: true,
};

export interface ErrorDetails {
  [key: string]: unknown;
}

export interface ScultaConnectorErrorOptions {
  retryable?: boolean;
  details?: ErrorDetails;
  cause?: unknown;
}

/**
 * 领域错误：所有适配器与核心逻辑统一抛出该类型，由 transport 映射为 HTTP/MCP 错误。
 * message 必须是可安全展示给用户的文案，不得包含内部密钥、断言或上游原始响应体。
 */
export class ScultaConnectorError extends Error {
  readonly code: ErrorCode;
  readonly httpStatus: number;
  readonly retryable: boolean;
  readonly details?: ErrorDetails;

  constructor(code: ErrorCode, message: string, options: ScultaConnectorErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'ScultaConnectorError';
    this.code = code;
    this.httpStatus = HTTP_STATUS[code];
    this.retryable = options.retryable ?? RETRYABLE[code];
    this.details = options.details;
  }
}

export function isScultaConnectorError(error: unknown): error is ScultaConnectorError {
  return error instanceof ScultaConnectorError;
}

export interface ErrorBody {
  code: ErrorCode;
  message: string;
  retryable: boolean;
  details?: ErrorDetails;
}

export function toErrorBody(error: ScultaConnectorError): ErrorBody {
  return {
    code: error.code,
    message: error.message,
    retryable: error.retryable,
    ...(error.details === undefined ? {} : { details: error.details }),
  };
}

export function asScultaConnectorError(error: unknown): ScultaConnectorError {
  if (isScultaConnectorError(error)) {
    return error;
  }
  return new ScultaConnectorError('CONNECTOR_UNAVAILABLE', '服务暂时不可用，请稍后重试', {
    cause: error,
  });
}
