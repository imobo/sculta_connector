import { describe, expect, it } from 'vitest';

import { createTestConfig } from '../../src/config/index.js';
import { createTestContext } from '../helpers.js';

describe('ExportService', () => {
  it('exports a glb artifact and returns a signed download receipt', async () => {
    const context = createTestContext();
    const result = await context.exportService.export(
      'user-1',
      { code: 'p = box(1, 1, 1)', format: 'glb' },
      { publicBaseUrl: 'https://sculta.test/' },
    );

    expect(result.filename).toBe('model.glb');
    expect(result.format).toBe('glb');
    expect(result.sizeBytes).toBe(Buffer.byteLength('fake:glb:p = box(1, 1, 1)'));
    expect(result.expiresAt).toBe('2026-12-25T11:00:00.000Z');
    expect(result.invariants).toEqual({ watertight: true, nonManifold: 0, verts: 8, faces: 6, execMs: 1.5 });
    expect(result.downloadUrl.startsWith('https://sculta.test/artifacts/')).toBe(true);

    expect(context.gateway.calls[0]?.request).toMatchObject({
      code: 'p = box(1, 1, 1)',
      strict: true,
      format: 'glb',
    });

    const parsed = new URL(result.downloadUrl);
    const id = parsed.pathname.split('/').pop() as string;
    const download = await context.artifactService.download(
      id,
      Number(parsed.searchParams.get('exp')),
      parsed.searchParams.get('sig') as string,
    );
    expect(download.contentType).toBe('model/gltf-binary');
    expect(download.bytes.toString('utf8')).toBe('fake:glb:p = box(1, 1, 1)');
  });

  it('defaults png render size to 512 and passes explicit sizes through', async () => {
    const context = createTestContext();
    await context.exportService.export(
      'user-1',
      { code: 'p = box(1, 1, 1)', format: 'png' },
      { publicBaseUrl: 'https://sculta.test' },
    );
    expect(context.gateway.calls[0]?.request).toMatchObject({ format: 'png', size: 512 });

    await context.exportService.export(
      'user-1',
      { code: 'p = box(1, 1, 1)', format: 'png', size: 1024 },
      { publicBaseUrl: 'https://sculta.test' },
    );
    expect(context.gateway.calls[1]?.request).toMatchObject({ format: 'png', size: 1024 });

    await context.exportService.export(
      'user-1',
      { code: 'p = box(1, 1, 1)', format: 'glb', size: 1024 },
      { publicBaseUrl: 'https://sculta.test' },
    );
    expect(context.gateway.calls[2]?.request).toMatchObject({ format: 'glb' });
    expect(context.gateway.calls[2]?.request).not.toHaveProperty('size');
  });

  it('rejects scripts over the configured byte limit', async () => {
    const base = createTestConfig();
    const context = createTestContext({ sculta: { ...base.sculta, maxCodeBytes: 4 } });
    await expect(
      context.exportService.export(
        'user-1',
        { code: '12345', format: 'glb' },
        { publicBaseUrl: 'https://sculta.test' },
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', details: { max_code_bytes: 4 } });
  });

  it('rejects artifacts over the configured size limit', async () => {
    const base = createTestConfig();
    const context = createTestContext({ artifact: { ...base.artifact, maxBytes: 4 } });
    await expect(
      context.exportService.export(
        'user-1',
        { code: 'p = box(1, 1, 1)', format: 'glb' },
        { publicBaseUrl: 'https://sculta.test' },
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', details: { max_artifact_bytes: 4 } });
  });

  it('propagates upstream errors', async () => {
    const context = createTestContext(
      {},
      {
        evalBinary: () => {
          throw new Error('upstream down');
        },
      },
    );
    await expect(
      context.exportService.export(
        'user-1',
        { code: 'p = box(1, 1, 1)', format: 'glb' },
        { publicBaseUrl: 'https://sculta.test' },
      ),
    ).rejects.toThrow('upstream down');
  });
});
