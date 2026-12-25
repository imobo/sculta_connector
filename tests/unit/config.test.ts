import { describe, expect, it } from 'vitest';

import { createTestConfig, loadConfig } from '../../src/config/index.js';

function baseEnv(): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'development',
    CHAM_RAG_INTERNAL_SECRET: '0123456789abcdef0123456789abcdef',
    SCULTA_ADAPTER: 'fake',
  };
}

describe('loadConfig', () => {
  it('parses defaults for the fake adapter', () => {
    const config = loadConfig(baseEnv());
    expect(config.mcp.port).toBe(8443);
    expect(config.mcp.maxResponseBytes).toBe(262_144);
    expect(config.mcp.callTimeoutMs).toBe(30_000);
    expect(config.sculta.adapter).toBe('fake');
    expect(config.sculta.perUserConcurrency).toBe(2);
    expect(config.sculta.globalMaxConcurrency).toBe(8);
    expect(config.artifact.ttlSeconds).toBe(3_600);
    expect(config.auth.assertionAudience).toBe('sculta');
    expect(config.auth.assertionIssuer).toBe('cham-rag');
  });

  it('requires SCULTA_BASE_URL for the real adapter', () => {
    expect(() => loadConfig({ ...baseEnv(), SCULTA_ADAPTER: 'http' })).toThrow();
    expect(() =>
      loadConfig({ ...baseEnv(), SCULTA_ADAPTER: 'http', SCULTA_BASE_URL: 'ftp://sculta.internal' }),
    ).toThrow();
    const config = loadConfig({
      ...baseEnv(),
      SCULTA_ADAPTER: 'http',
      SCULTA_BASE_URL: 'http://127.0.0.1:8080',
    });
    expect(config.sculta.baseUrl).toBe('http://127.0.0.1:8080');
  });

  it('rejects per-user concurrency greater than global concurrency', () => {
    expect(() =>
      loadConfig({ ...baseEnv(), SCULTA_PER_USER_CONCURRENCY: '4', SCULTA_GLOBAL_MAX_CONCURRENCY: '2' }),
    ).toThrow();
  });

  it('requires TLS cert and key to be configured together', () => {
    expect(() => loadConfig({ ...baseEnv(), MCP_TLS_CERT_FILE: '/run/tls/mcp/tls.crt' })).toThrow();
    expect(() => loadConfig({ ...baseEnv(), MCP_TLS_KEY_FILE: '/run/tls/mcp/tls.key' })).toThrow();
  });

  it('rejects production without TLS, with fake adapter, or with sample secret', () => {
    expect(() => loadConfig({ ...baseEnv(), NODE_ENV: 'production' })).toThrow();
    const tlsEnv = {
      ...baseEnv(),
      NODE_ENV: 'production',
      SCULTA_ADAPTER: 'http',
      SCULTA_BASE_URL: 'http://sculta-server:8080',
      MCP_TLS_CERT_FILE: '/run/tls/mcp/tls.crt',
      MCP_TLS_KEY_FILE: '/run/tls/mcp/tls.key',
    };
    expect(loadConfig(tlsEnv).nodeEnv).toBe('production');
    expect(() => loadConfig({ ...tlsEnv, SCULTA_ADAPTER: 'fake' })).toThrow();
    expect(() =>
      loadConfig({ ...tlsEnv, CHAM_RAG_INTERNAL_SECRET: 'replace-with-32-byte-hex-secret-0123456789ab' }),
    ).toThrow();
  });

  it('keeps tracing disabled by default and fails closed when enabled without endpoint', () => {
    expect(loadConfig(baseEnv()).tracing).toMatchObject({ enabled: false, serviceName: 'sculta-connector' });
    expect(() => loadConfig({ ...baseEnv(), OTEL_ENABLED: 'true' })).toThrow();
    const enabled = loadConfig({
      ...baseEnv(),
      OTEL_ENABLED: 'true',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://otel-collector:4318',
    });
    expect(enabled.tracing).toMatchObject({ enabled: true, endpoint: 'http://otel-collector:4318' });
  });

  it('validates artifact public base url and settings', () => {
    expect(() => loadConfig({ ...baseEnv(), ARTIFACT_PUBLIC_BASE_URL: 'not-a-url' })).toThrow();
    const config = loadConfig({
      ...baseEnv(),
      ARTIFACT_PUBLIC_BASE_URL: 'https://sculta.example.internal',
      ARTIFACT_TTL_SECONDS: '600',
      ARTIFACT_MAX_BYTES: '1024',
    });
    expect(config.artifact).toMatchObject({
      publicBaseUrl: 'https://sculta.example.internal',
      ttlSeconds: 600,
      maxBytes: 1024,
    });
  });

  it('merges nested test config overrides', () => {
    const config = createTestConfig({ mcp: { ...createTestConfig().mcp, callTimeoutMs: 123 } });
    expect(config.mcp.callTimeoutMs).toBe(123);
    expect(config.auth.assertionAudience).toBe('sculta');
    expect(config.sculta.adapter).toBe('fake');
  });
});
