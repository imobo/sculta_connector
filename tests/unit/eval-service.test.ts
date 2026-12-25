import { describe, expect, it } from 'vitest';

import { createTestConfig } from '../../src/config/index.js';
import type { ScultaObservation } from '../../src/contracts/types.js';
import { createTestContext, deferred } from '../helpers.js';

describe('EvalService', () => {
  it('maps a successful observation and applies strict=true by default', async () => {
    const context = createTestContext();
    const result = await context.evalService.eval('user-1', { code: 'p = box(1, 1, 1)' });

    expect(result.ok).toBe(true);
    expect(result.parts.p).toMatchObject({ watertight: true });
    expect(context.gateway.calls[0]?.method).toBe('evalJson');
    expect(context.gateway.calls[0]?.request).toMatchObject({ code: 'p = box(1, 1, 1)', strict: true });
  });

  it('forwards strict/unit/part and the abort signal', async () => {
    const context = createTestContext();
    const controller = new AbortController();
    await context.evalService.eval(
      'user-1',
      { code: 'p = box(1, 1, 1)', strict: false, unit: 'mm', part: 'p' },
      { signal: controller.signal },
    );
    expect(context.gateway.calls[0]?.request).toMatchObject({
      code: 'p = box(1, 1, 1)',
      strict: false,
      unit: 'mm',
      part: 'p',
    });
    expect(context.gateway.calls[0]?.signal).toBe(controller.signal);
  });

  it('rejects scripts over the configured byte limit', async () => {
    const base = createTestConfig();
    const context = createTestContext({ sculta: { ...base.sculta, maxCodeBytes: 4 } });
    await expect(context.evalService.eval('user-1', { code: '12345' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: { max_code_bytes: 4 },
    });
  });

  it('maps ok=false observations to SCRIPT_ERROR with bounded diagnostics', async () => {
    const context = createTestContext(
      {},
      {
        evalJson: () => ({
          ok: false,
          booleanApproximate: false,
          elapsedMs: 2,
          text: 'line1\nline2',
          parts: {},
          diff: '',
          warnings: ['WT!=ok', 'NM>0'],
        }),
      },
    );
    await expect(context.evalService.eval('user-1', { code: 'bad' })).rejects.toMatchObject({
      code: 'SCRIPT_ERROR',
      message: '脚本执行未通过校验：WT!=ok; NM>0',
      details: { ok: false, warnings: ['WT!=ok', 'NM>0'], text: 'line1\nline2' },
    });
  });

  it('passes through boolean_approximate on successful json observations', async () => {
    const context = createTestContext(
      {},
      {
        evalJson: () => ({
          ok: true,
          booleanApproximate: true,
          elapsedMs: 3,
          text: 'approximate',
          parts: {},
          diff: '',
          warnings: ['shifted'],
        }),
      },
    );
    const result = await context.evalService.eval('user-1', { code: 'p = box(1, 1, 1)' });
    expect(result.booleanApproximate).toBe(true);
    expect(result.warnings).toEqual(['shifted']);
  });

  it('applies the per-user concurrency limit', async () => {
    const base = createTestConfig();
    const pending = deferred<ScultaObservation>();
    const context = createTestContext(
      { sculta: { ...base.sculta, perUserConcurrency: 1, globalMaxConcurrency: 1 } },
      { evalJson: () => pending.promise },
    );

    const first = context.evalService.eval('user-1', { code: 'p = box(1, 1, 1)' });
    await expect(context.evalService.eval('user-1', { code: 'p = box(1, 1, 1)' })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      details: { scope: 'user' },
    });
    pending.resolve({
      ok: true,
      booleanApproximate: false,
      elapsedMs: 1,
      text: 'OK',
      parts: {},
      diff: '',
      warnings: [],
    });
    await expect(first).resolves.toMatchObject({ ok: true });
  });
});
