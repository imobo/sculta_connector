import { z } from 'zod';

export type NodeEnv = 'development' | 'test' | 'production';
export type LogFormat = 'json' | 'pretty';
export type ScultaAdapterKind = 'http' | 'fake';

export interface McpConfig {
  host: string;
  port: number;
  tlsCertFile?: string;
  tlsKeyFile?: string;
  maxResponseBytes: number;
  callTimeoutMs: number;
}

export interface AuthConfig {
  internalSecret: string;
  assertionIssuer: string;
  assertionAudience: string;
  assertionMaxAgeSeconds: number;
  assertionClockSkewSeconds: number;
}

export interface ScultaConfig {
  adapter: ScultaAdapterKind;
  baseUrl?: string;
  requestTimeoutMs: number;
  maxCodeBytes: number;
  perUserConcurrency: number;
  globalMaxConcurrency: number;
}

export interface ArtifactConfig {
  dir: string;
  ttlSeconds: number;
  maxBytes: number;
  publicBaseUrl?: string;
  cleanupIntervalSeconds: number;
}

export interface TracingConfig {
  enabled: boolean;
  endpoint?: string;
  serviceName: string;
}

export interface AppConfig {
  nodeEnv: NodeEnv;
  logLevel: string;
  logFormat: LogFormat;
  shutdownTimeoutMs: number;
  mcp: McpConfig;
  auth: AuthConfig;
  sculta: ScultaConfig;
  artifact: ArtifactConfig;
  tracing: TracingConfig;
  metricsEnabled: boolean;
}

const booleanFromEnv = (defaultValue: boolean) =>
  z
    .enum(['true', 'false'])
    .default(defaultValue ? 'true' : 'false')
    .transform((value) => value === 'true');

const httpUrl = z
  .string()
  .url()
  .refine((value) => /^https?:\/\//i.test(value), { message: '必须是 http/https URL' });

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LOG_LEVEL: z.string().default('info'),
    LOG_FORMAT: z.enum(['json', 'pretty']).default('json'),
    SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),

    MCP_HOST: z.string().default('0.0.0.0'),
    MCP_PORT: z.coerce.number().int().min(1).max(65_535).default(8443),
    MCP_TLS_CERT_FILE: z.string().optional(),
    MCP_TLS_KEY_FILE: z.string().optional(),
    MCP_MAX_RESPONSE_BYTES: z.coerce.number().int().positive().default(262_144),
    MCP_CALL_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),

    CHAM_RAG_INTERNAL_SECRET: z.string().min(32),
    ASSERTION_ISSUER: z.string().min(1).default('cham-rag'),
    ASSERTION_AUDIENCE: z.string().min(1).default('sculta'),
    ASSERTION_MAX_AGE_SECONDS: z.coerce.number().int().positive().max(60).default(60),
    ASSERTION_CLOCK_SKEW_SECONDS: z.coerce.number().int().min(0).max(30).default(30),

    SCULTA_ADAPTER: z.enum(['http', 'fake']).default('http'),
    SCULTA_BASE_URL: httpUrl.optional(),
    SCULTA_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(25_000),
    SCULTA_MAX_CODE_BYTES: z.coerce.number().int().positive().default(65_536),
    SCULTA_PER_USER_CONCURRENCY: z.coerce.number().int().positive().default(2),
    SCULTA_GLOBAL_MAX_CONCURRENCY: z.coerce.number().int().positive().default(8),

    ARTIFACT_DIR: z.string().min(1).default('./data/artifacts'),
    ARTIFACT_TTL_SECONDS: z.coerce.number().int().positive().default(3_600),
    ARTIFACT_MAX_BYTES: z.coerce.number().int().positive().default(16_777_216),
    ARTIFACT_PUBLIC_BASE_URL: httpUrl.optional(),
    ARTIFACT_CLEANUP_INTERVAL_SECONDS: z.coerce.number().int().positive().default(300),

    METRICS_ENABLED: booleanFromEnv(true),

    OTEL_ENABLED: booleanFromEnv(false),
    OTEL_EXPORTER_OTLP_ENDPOINT: httpUrl.optional(),
    OTEL_SERVICE_NAME: z.string().min(1).default('sculta-connector'),
  })
  .superRefine((env, ctx) => {
    if (env.SCULTA_PER_USER_CONCURRENCY > env.SCULTA_GLOBAL_MAX_CONCURRENCY) {
      ctx.addIssue({ code: 'custom', message: 'SCULTA_PER_USER_CONCURRENCY 不能大于 SCULTA_GLOBAL_MAX_CONCURRENCY' });
    }
    if (Boolean(env.MCP_TLS_CERT_FILE) !== Boolean(env.MCP_TLS_KEY_FILE)) {
      ctx.addIssue({ code: 'custom', message: 'MCP_TLS_CERT_FILE 与 MCP_TLS_KEY_FILE 必须同时配置' });
    }
    if (env.NODE_ENV === 'production') {
      if (env.SCULTA_ADAPTER === 'fake') {
        ctx.addIssue({ code: 'custom', message: '生产环境禁止 SCULTA_ADAPTER=fake' });
      }
      if (!env.MCP_TLS_CERT_FILE || !env.MCP_TLS_KEY_FILE) {
        ctx.addIssue({ code: 'custom', message: '生产环境必须配置 MCP TLS 证书与私钥' });
      }
      if (env.CHAM_RAG_INTERNAL_SECRET.includes('replace-with') || env.CHAM_RAG_INTERNAL_SECRET.includes('changeme')) {
        ctx.addIssue({ code: 'custom', message: '生产环境禁止使用示例内部密钥' });
      }
    }
    if (env.SCULTA_ADAPTER === 'http' && !env.SCULTA_BASE_URL) {
      ctx.addIssue({ code: 'custom', message: 'SCULTA_ADAPTER=http 时必须配置 SCULTA_BASE_URL' });
    }
    if (env.OTEL_ENABLED && !env.OTEL_EXPORTER_OTLP_ENDPOINT) {
      ctx.addIssue({ code: 'custom', message: 'OTEL_ENABLED=true 时必须配置 OTEL_EXPORTER_OTLP_ENDPOINT' });
    }
  });

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.parse(env);

  return {
    nodeEnv: parsed.NODE_ENV,
    logLevel: parsed.LOG_LEVEL,
    logFormat: parsed.LOG_FORMAT,
    shutdownTimeoutMs: parsed.SHUTDOWN_TIMEOUT_MS,
    mcp: {
      host: parsed.MCP_HOST,
      port: parsed.MCP_PORT,
      tlsCertFile: parsed.MCP_TLS_CERT_FILE,
      tlsKeyFile: parsed.MCP_TLS_KEY_FILE,
      maxResponseBytes: parsed.MCP_MAX_RESPONSE_BYTES,
      callTimeoutMs: parsed.MCP_CALL_TIMEOUT_MS,
    },
    auth: {
      internalSecret: parsed.CHAM_RAG_INTERNAL_SECRET,
      assertionIssuer: parsed.ASSERTION_ISSUER,
      assertionAudience: parsed.ASSERTION_AUDIENCE,
      assertionMaxAgeSeconds: parsed.ASSERTION_MAX_AGE_SECONDS,
      assertionClockSkewSeconds: parsed.ASSERTION_CLOCK_SKEW_SECONDS,
    },
    sculta: {
      adapter: parsed.SCULTA_ADAPTER,
      baseUrl: parsed.SCULTA_BASE_URL,
      requestTimeoutMs: parsed.SCULTA_REQUEST_TIMEOUT_MS,
      maxCodeBytes: parsed.SCULTA_MAX_CODE_BYTES,
      perUserConcurrency: parsed.SCULTA_PER_USER_CONCURRENCY,
      globalMaxConcurrency: parsed.SCULTA_GLOBAL_MAX_CONCURRENCY,
    },
    artifact: {
      dir: parsed.ARTIFACT_DIR,
      ttlSeconds: parsed.ARTIFACT_TTL_SECONDS,
      maxBytes: parsed.ARTIFACT_MAX_BYTES,
      publicBaseUrl: parsed.ARTIFACT_PUBLIC_BASE_URL,
      cleanupIntervalSeconds: parsed.ARTIFACT_CLEANUP_INTERVAL_SECONDS,
    },
    tracing: {
      enabled: parsed.OTEL_ENABLED,
      endpoint: parsed.OTEL_EXPORTER_OTLP_ENDPOINT,
      serviceName: parsed.OTEL_SERVICE_NAME,
    },
    metricsEnabled: parsed.METRICS_ENABLED,
  };
}

export function createTestConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const base: AppConfig = {
    nodeEnv: 'test',
    logLevel: 'silent',
    logFormat: 'json',
    shutdownTimeoutMs: 1_000,
    mcp: {
      host: '127.0.0.1',
      port: 18_443,
      maxResponseBytes: 262_144,
      callTimeoutMs: 30_000,
    },
    auth: {
      internalSecret: 'test-internal-secret-0123456789abcdef',
      assertionIssuer: 'cham-rag',
      assertionAudience: 'sculta',
      assertionMaxAgeSeconds: 60,
      assertionClockSkewSeconds: 5,
    },
    sculta: {
      adapter: 'fake',
      requestTimeoutMs: 5_000,
      maxCodeBytes: 65_536,
      perUserConcurrency: 2,
      globalMaxConcurrency: 8,
    },
    artifact: {
      dir: './data/test-artifacts',
      ttlSeconds: 3_600,
      maxBytes: 16_777_216,
      publicBaseUrl: 'https://sculta.test',
      cleanupIntervalSeconds: 300,
    },
    tracing: {
      enabled: false,
      serviceName: 'sculta-connector-test',
    },
    metricsEnabled: false,
  };
  return {
    ...base,
    ...overrides,
    mcp: { ...base.mcp, ...overrides.mcp },
    auth: { ...base.auth, ...overrides.auth },
    sculta: { ...base.sculta, ...overrides.sculta },
    artifact: { ...base.artifact, ...overrides.artifact },
    tracing: { ...base.tracing, ...overrides.tracing },
  };
}
