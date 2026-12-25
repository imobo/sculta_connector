import { randomBytes } from 'node:crypto';

import { ARTIFACT_ID_BYTES } from '../../contracts/constants.js';
import type { ArtifactCreateInput, ArtifactRecord } from '../../contracts/types.js';
import type { ArtifactStore } from '../../core/ports.js';

/** 测试与 fake adapter 使用的内存产物存储；与文件存储共享同一 ArtifactStore 接口。 */
export class InMemoryArtifactStore implements ArtifactStore {
  private readonly records = new Map<string, ArtifactRecord & { bytes: Buffer }>();

  async put(input: ArtifactCreateInput & { createdAt: string; expiresAt: string }): Promise<ArtifactRecord> {
    const id = randomBytes(ARTIFACT_ID_BYTES).toString('hex');
    const record: ArtifactRecord = {
      id,
      userId: input.userId,
      filename: input.filename,
      contentType: input.contentType,
      sizeBytes: input.bytes.length,
      createdAt: input.createdAt,
      expiresAt: input.expiresAt,
    };
    this.records.set(id, { ...record, bytes: Buffer.from(input.bytes) });
    return record;
  }

  async get(id: string): Promise<(ArtifactRecord & { bytes: Buffer }) | null> {
    const record = this.records.get(id);
    return record ? { ...record, bytes: Buffer.from(record.bytes) } : null;
  }

  async purgeExpired(nowMs: number): Promise<number> {
    let removed = 0;
    for (const [id, record] of this.records) {
      if (new Date(record.expiresAt).getTime() <= nowMs) {
        this.records.delete(id);
        removed += 1;
      }
    }
    return removed;
  }
}
