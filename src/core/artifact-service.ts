import { ARTIFACT_ID_PATTERN } from '../contracts/constants.js';
import { ScultaConnectorError } from '../contracts/errors.js';
import type { ArtifactCreateInput, ArtifactDownload, ArtifactRecord } from '../contracts/types.js';
import { signArtifactDownload, verifyArtifactDownload } from './artifact-url.js';
import type { ArtifactServicePort, ArtifactStore, Clock } from './ports.js';

export interface ArtifactServiceOptions {
  ttlSeconds: number;
  maxBytes: number;
  signingSecret: string;
}

/**
 * 产物深模块：负责大小上限、TTL、签名下载链接与按用户隔离的读取校验。
 * 具体落盘/内存存储由 ArtifactStore 适配器实现。
 */
export class ArtifactService implements ArtifactServicePort {
  constructor(
    private readonly store: ArtifactStore,
    private readonly clock: Clock,
    private readonly options: ArtifactServiceOptions,
  ) {}

  async create(input: ArtifactCreateInput): Promise<ArtifactRecord> {
    if (input.bytes.length > this.options.maxBytes) {
      throw new ScultaConnectorError(
        'VALIDATION_ERROR',
        `导出产物超出大小上限（${this.options.maxBytes} 字节），请降低模型复杂度或改用更紧凑的格式`,
        { details: { max_artifact_bytes: this.options.maxBytes } },
      );
    }
    const nowMs = this.clock.nowMs();
    return this.store.put({
      ...input,
      createdAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + this.options.ttlSeconds * 1_000).toISOString(),
    });
  }

  downloadUrl(record: ArtifactRecord, publicBaseUrl: string): string {
    const exp = Math.floor(new Date(record.expiresAt).getTime() / 1_000);
    const sig = signArtifactDownload(this.options.signingSecret, record.id, exp);
    const base = publicBaseUrl.replace(/\/+$/, '');
    return `${base}/artifacts/${record.id}?exp=${exp}&sig=${encodeURIComponent(sig)}`;
  }

  async download(id: string, exp: number, sig: string): Promise<ArtifactDownload> {
    if (!ARTIFACT_ID_PATTERN.test(id) || !Number.isInteger(exp) || exp <= 0 || !sig) {
      throw new ScultaConnectorError('ARTIFACT_NOT_FOUND', '产物不存在或已过期');
    }
    if (!verifyArtifactDownload(this.options.signingSecret, id, exp, sig)) {
      throw new ScultaConnectorError('ARTIFACT_NOT_FOUND', '产物不存在或已过期');
    }
    const nowMs = this.clock.nowMs();
    if (exp * 1_000 <= nowMs) {
      throw new ScultaConnectorError('ARTIFACT_NOT_FOUND', '产物不存在或已过期');
    }
    const record = await this.store.get(id);
    if (!record || new Date(record.expiresAt).getTime() <= nowMs) {
      throw new ScultaConnectorError('ARTIFACT_NOT_FOUND', '产物不存在或已过期');
    }
    return {
      artifactId: record.id,
      userId: record.userId,
      filename: record.filename,
      contentType: record.contentType,
      bytes: record.bytes,
    };
  }

  async purgeExpired(): Promise<number> {
    return this.store.purgeExpired(this.clock.nowMs());
  }
}
