import { describe, expect, it } from 'vitest';

import { createTestConfig } from '../../src/config/index.js';
import { SystemClock } from '../../src/core/clock.js';
import { PinoAuditLogger } from '../../src/observability/audit.js';
import { createLogger } from '../../src/observability/logger.js';
import { Metrics } from '../../src/observability/metrics.js';
import { isSensitiveKey, REDACT_PATHS } from '../../src/observability/redaction.js';
import { resolveTraceUrl, startTracing, traceToolCall } from '../../src/observability/tracing.js';

describe('observability', () => {
  it('creates a logger and writes an audit event', () => {
    const logger = createLogger(createTestConfig({ logLevel: 'silent' }));
    logger.info({ event: 'test' }, 'hello');
    const audit = new PinoAuditLogger(logger);
    expect(() => audit.log('sculta_tool_call', { user_id: 'user-1' })).not.toThrow();
  });

  it('records sculta metrics', async () => {
    const metrics = new Metrics(false);
    metrics.toolCall('eval', 'success');
    metrics.observeTool('eval', 0.1);
    metrics.authInvalid();
    metrics.rateLimit('tool');
    metrics.artifact('glb');
    const output = await metrics.registry.metrics();
    expect(output).toContain('sculta_tool_calls_total');
    expect(output).toContain('sculta_tool_duration_seconds');
    expect(output).toContain('sculta_auth_invalid_total');
    expect(output).toContain('sculta_rate_limited_total');
    expect(output).toContain('sculta_artifacts_total');
  });

  it('provides a system clock', () => {
    const clock = new SystemClock();
    expect(clock.nowMs()).toBeGreaterThan(0);
    const iso = clock.nowIso();
    expect(new Date(iso).toISOString()).toBe(iso);
  });

  it('centralizes redaction rules for headers and signatures', () => {
    expect(REDACT_PATHS).toContain('headers["x-internal-secret"]');
    expect(REDACT_PATHS).toContain('headers["x-user-assertion"]');
    expect(REDACT_PATHS).toContain('query.sig');
    expect(isSensitiveKey('password')).toBe(true);
    expect(isSensitiveKey('x-internal-secret')).toBe(true);
    expect(isSensitiveKey('sig')).toBe(true);
    expect(isSensitiveKey('code')).toBe(false);
  });

  it('normalizes OTLP base endpoints to the traces signal path', () => {
    expect(resolveTraceUrl('http://collector:4318')).toBe('http://collector:4318/v1/traces');
    expect(resolveTraceUrl('http://collector:4318/')).toBe('http://collector:4318/v1/traces');
    expect(resolveTraceUrl('http://collector:4318/v1/traces')).toBe('http://collector:4318/v1/traces');
  });

  it('starts and stops tracing, and wraps tool calls', async () => {
    const logger = createLogger(createTestConfig({ logLevel: 'silent' }));
    const disabled = startTracing({ enabled: false, serviceName: 'test' }, logger);
    await expect(disabled.shutdown()).resolves.toBeUndefined();

    await expect(traceToolCall('eval', async () => 'ok')).resolves.toBe('ok');
    await expect(
      traceToolCall('export', async () => {
        throw new Error('tool failed');
      }),
    ).rejects.toThrow('tool failed');
  });
});
