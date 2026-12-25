import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { FileArtifactStore } from '../../src/adapters/artifact/file-artifact-store.js';

describe('FileArtifactStore', () => {
  let dir: string | undefined;

  afterEach(async () => {
    if (dir) {
      await rm(dir, { recursive: true, force: true });
      dir = undefined;
    }
  });

  it('writes, reads and purges artifacts on disk', async () => {
    dir = await mkdtemp(join(tmpdir(), 'sculta-connector-artifacts-'));
    const store = new FileArtifactStore(dir);
    const record = await store.put({
      userId: 'user-1',
      filename: 'model.glb',
      contentType: 'model/gltf-binary',
      bytes: Buffer.from('glb-bytes', 'utf8'),
      createdAt: '2026-12-25T10:00:00.000Z',
      expiresAt: '2026-12-25T11:00:00.000Z',
    });

    expect(record.id).toMatch(/^[a-f0-9]{32}$/);
    expect(record.sizeBytes).toBe(9);
    const loaded = await store.get(record.id);
    expect(loaded?.bytes.toString('utf8')).toBe('glb-bytes');
    expect(loaded?.filename).toBe('model.glb');

    expect(await store.purgeExpired(new Date('2026-12-25T10:30:00.000Z').getTime())).toBe(0);
    expect(await store.purgeExpired(new Date('2026-12-25T11:00:01.000Z').getTime())).toBe(1);
    expect(await store.get(record.id)).toBeNull();
  });

  it('rejects path traversal ids and missing files', async () => {
    dir = await mkdtemp(join(tmpdir(), 'sculta-connector-artifacts-'));
    const store = new FileArtifactStore(dir);
    expect(await store.get('../../etc/passwd')).toBeNull();
    expect(await store.get('f'.repeat(32))).toBeNull();
  });

  it('returns zero when purging a missing directory', async () => {
    dir = join(tmpdir(), `sculta-connector-missing-${Date.now()}`);
    const store = new FileArtifactStore(dir);
    expect(await store.purgeExpired(Date.now())).toBe(0);
  });
});
