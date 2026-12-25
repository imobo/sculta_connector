import { describe, expect, it } from 'vitest';

import { ConcurrencyGate } from '../../src/core/concurrency-gate.js';
import { deferred } from '../helpers.js';

describe('ConcurrencyGate', () => {
  it('runs operations and releases capacity on completion and failure', async () => {
    const gate = new ConcurrencyGate({ perUserMax: 1, globalMax: 1 });
    await expect(gate.run('user-1', async () => 'ok')).resolves.toBe('ok');
    await expect(
      gate.run('user-1', async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    await expect(gate.run('user-1', async () => 'again')).resolves.toBe('again');
  });

  it('rejects per-user concurrency over the limit', async () => {
    const gate = new ConcurrencyGate({ perUserMax: 1, globalMax: 4 });
    const pending = deferred<string>();
    const first = gate.run('user-1', () => pending.promise);
    await expect(gate.run('user-1', async () => 'second')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      details: { scope: 'user', limit: 1 },
    });
    pending.resolve('first');
    await expect(first).resolves.toBe('first');
    await expect(gate.run('user-1', async () => 'third')).resolves.toBe('third');
  });

  it('rejects global concurrency over the limit across users', async () => {
    const gate = new ConcurrencyGate({ perUserMax: 1, globalMax: 1 });
    const pending = deferred<string>();
    const first = gate.run('user-1', () => pending.promise);
    await expect(gate.run('user-2', async () => 'second')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      details: { scope: 'global', limit: 1 },
    });
    pending.resolve('first');
    await expect(first).resolves.toBe('first');
  });
});
