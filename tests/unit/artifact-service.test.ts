import { describe, expect, it } from 'vitest';

import { createTestConfig } from '../../src/config/index.js';
import { createTestContext } from '../helpers.js';

describe('ArtifactService', () => {
  it('creates an artifact, builds a signed url and downloads it back', async () => {
    const context = createTestContext();
    const bytes = Buffer.from('glb-bytes', 'utf8');
    const record = await context.artifactService.create({
      userId: 'user-1',
      filename: 'model.glb',
      contentType: 'model/gltf-binary',
      bytes,
    });

    expect(record.id).toMatch(/^[a-f0-9]{32}$/);
    expect(record.sizeBytes).toBe(bytes.length);
    expect(record.expiresAt).toBe('2026-12-25T11:00:00.000Z');

    const url = context.artifactService.downloadUrl(record, 'https://sculta.test/');
    expect(url.startsWith('https://sculta.test/artifacts/')).toBe(true);
    const parsed = new URL(url);
    const id = parsed.pathname.split('/').pop() as string;
    const exp = Number(parsed.searchParams.get('exp'));
    const sig = parsed.searchParams.get('sig') as string;

    const download = await context.artifactService.download(id, exp, sig);
    expect(download.bytes.equals(bytes)).toBe(true);
    expect(download.filename).toBe('model.glb');
    expect(download.contentType).toBe('model/gltf-binary');
    expect(download.userId).toBe('user-1');
    expect(download.artifactId).toBe(record.id);
  });

  it('rejects artifacts larger than the configured limit', async () => {
    const base = createTestConfig();
    const context = createTestContext({ artifact: { ...base.artifact, maxBytes: 4 } });
    await expect(
      context.artifactService.create({
        userId: 'user-1',
        filename: 'model.glb',
        contentType: 'model/gltf-binary',
        bytes: Buffer.from('12345', 'utf8'),
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', details: { max_artifact_bytes: 4 } });
  });

  it('rejects invalid, tampered, expired or missing artifacts', async () => {
    const context = createTestContext();
    const record = await context.artifactService.create({
      userId: 'user-1',
      filename: 'model.glb',
      contentType: 'model/gltf-binary',
      bytes: Buffer.from('glb', 'utf8'),
    });
    const url = new URL(context.artifactService.downloadUrl(record, 'https://sculta.test'));
    const exp = Number(url.searchParams.get('exp'));
    const sig = url.searchParams.get('sig') as string;

    await expect(context.artifactService.download('../../etc/passwd', exp, sig)).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_FOUND',
    });
    await expect(context.artifactService.download(record.id, exp, `${sig}x`)).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_FOUND',
    });
    await expect(context.artifactService.download(record.id, exp + 1, sig)).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_FOUND',
    });

    // 合法签名但产物不存在：签名按指定 id 生成，避免用随机 id 猜测。
    const missingId = 'f'.repeat(32);
    const missingUrl = context.artifactService.downloadUrl({ ...record, id: missingId }, 'https://sculta.test');
    const missing = new URL(missingUrl);
    await expect(
      context.artifactService.download(
        missingId,
        Number(missing.searchParams.get('exp')),
        missing.searchParams.get('sig') as string,
      ),
    ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_FOUND' });

    context.clock.advance(3_601_000);
    await expect(context.artifactService.download(record.id, exp, sig)).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_FOUND',
    });
  });

  it('purges expired artifacts', async () => {
    const context = createTestContext();
    for (const name of ['a.glb', 'b.png']) {
      await context.artifactService.create({
        userId: 'user-1',
        filename: name,
        contentType: 'application/octet-stream',
        bytes: Buffer.from(name, 'utf8'),
      });
    }
    expect(await context.artifactService.purgeExpired()).toBe(0);
    context.clock.advance(3_601_000);
    expect(await context.artifactService.purgeExpired()).toBe(2);
  });
});
