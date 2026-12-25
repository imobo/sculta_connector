import { randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { ARTIFACT_ID_BYTES, ARTIFACT_ID_PATTERN } from '../../contracts/constants.js';
import type { ArtifactCreateInput, ArtifactRecord } from '../../contracts/types.js';
import type { ArtifactStore } from '../../core/ports.js';

const METADATA_SUFFIX = '.json';

function isNotFound(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}

/**
 * 本地卷产物存储：产物字节与元数据分文件保存，ID 由随机数生成。
 * 读取与清理都先校验 ID 格式，阻断路径穿越。
 */
export class FileArtifactStore implements ArtifactStore {
  constructor(private readonly dir: string) {}

  private blobPath(id: string): string {
    return join(this.dir, `${id}.bin`);
  }

  private metaPath(id: string): string {
    return join(this.dir, `${id}${METADATA_SUFFIX}`);
  }

  async put(input: ArtifactCreateInput & { createdAt: string; expiresAt: string }): Promise<ArtifactRecord> {
    await mkdir(this.dir, { recursive: true });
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
    try {
      await writeFile(this.blobPath(id), input.bytes);
      await writeFile(this.metaPath(id), JSON.stringify(record), 'utf8');
    } catch (error) {
      // 写入中途失败时清理半成品，避免留下无元数据的孤儿字节文件。
      await unlink(this.blobPath(id)).catch(() => undefined);
      await unlink(this.metaPath(id)).catch(() => undefined);
      throw error;
    }
    return record;
  }

  async get(id: string): Promise<(ArtifactRecord & { bytes: Buffer }) | null> {
    if (!ARTIFACT_ID_PATTERN.test(id)) {
      return null;
    }
    try {
      const meta = JSON.parse(await readFile(this.metaPath(id), 'utf8')) as ArtifactRecord;
      const bytes = await readFile(this.blobPath(id));
      return { ...meta, bytes };
    } catch (error) {
      if (isNotFound(error)) {
        // 产物已过期清理或从未存在，统一按不存在返回。
        return null;
      }
      throw error;
    }
  }

  async purgeExpired(nowMs: number): Promise<number> {
    let entries: string[];
    try {
      entries = await readdir(this.dir);
    } catch (error) {
      if (isNotFound(error)) {
        return 0;
      }
      throw error;
    }
    let removed = 0;
    for (const entry of entries) {
      if (!entry.endsWith(METADATA_SUFFIX)) {
        continue;
      }
      const id = entry.slice(0, -METADATA_SUFFIX.length);
      if (!ARTIFACT_ID_PATTERN.test(id)) {
        continue;
      }
      let meta: ArtifactRecord;
      try {
        meta = JSON.parse(await readFile(this.metaPath(id), 'utf8')) as ArtifactRecord;
      } catch {
        // 元数据损坏或不可读时跳过，避免清理过程因单条脏数据中断。
        continue;
      }
      if (new Date(meta.expiresAt).getTime() > nowMs) {
        continue;
      }
      // 清理阶段以“尽量删除”为目标：单文件删除失败不阻塞其余过期产物回收。
      await unlink(this.metaPath(id)).catch(() => undefined);
      await unlink(this.blobPath(id)).catch(() => undefined);
      removed += 1;
    }
    return removed;
  }
}
