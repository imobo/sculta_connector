import { ARTIFACT_CONTENT_TYPES, RENDER_SIZE_DEFAULT } from '../contracts/constants.js';
import { ScultaConnectorError } from '../contracts/errors.js';
import type { ExportInput, ExportResult } from '../contracts/types.js';
import type { ConcurrencyGate } from './concurrency-gate.js';
import type { ArtifactServicePort, ExportServicePort, ScultaGateway } from './ports.js';

export interface ExportServiceOptions {
  maxCodeBytes: number;
}

/** export 深模块：二进制导出、产物落库与签名下载链接生成，响应不内联二进制。 */
export class ExportService implements ExportServicePort {
  constructor(
    private readonly gateway: ScultaGateway,
    private readonly gate: ConcurrencyGate,
    private readonly artifacts: ArtifactServicePort,
    private readonly options: ExportServiceOptions,
  ) {}

  async export(
    userId: string,
    input: ExportInput,
    options: { publicBaseUrl: string; signal?: AbortSignal },
  ): Promise<ExportResult> {
    const codeBytes = Buffer.byteLength(input.code, 'utf8');
    if (codeBytes > this.options.maxCodeBytes) {
      throw new ScultaConnectorError(
        'VALIDATION_ERROR',
        `脚本长度超出上限（${this.options.maxCodeBytes} 字节），请缩小脚本`,
        {
          details: { max_code_bytes: this.options.maxCodeBytes },
        },
      );
    }

    const size = input.format === 'png' ? (input.size ?? RENDER_SIZE_DEFAULT) : undefined;
    const binary = await this.gate.run(userId, () =>
      this.gateway.evalBinary(
        {
          code: input.code,
          strict: input.strict ?? true,
          unit: input.unit,
          part: input.part,
          format: input.format,
          ...(size === undefined ? {} : { size }),
        },
        { signal: options.signal },
      ),
    );

    const record = await this.artifacts.create({
      userId,
      filename: `model.${input.format}`,
      contentType: ARTIFACT_CONTENT_TYPES[input.format],
      bytes: binary.bytes,
    });

    return {
      downloadUrl: this.artifacts.downloadUrl(record, options.publicBaseUrl),
      filename: record.filename,
      sizeBytes: record.sizeBytes,
      format: input.format,
      expiresAt: record.expiresAt,
      invariants: {
        watertight: binary.invariants.watertight,
        nonManifold: binary.invariants.nonManifold,
        verts: binary.invariants.verts,
        faces: binary.invariants.faces,
        execMs: binary.invariants.execMs,
      },
    };
  }
}
