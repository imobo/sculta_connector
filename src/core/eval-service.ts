import { ScultaConnectorError } from '../contracts/errors.js';
import type { EvalInput, EvalResult, ScultaObservation } from '../contracts/types.js';
import type { ConcurrencyGate } from './concurrency-gate.js';
import type { EvalServicePort, GatewayCallOptions, ScultaGateway } from './ports.js';
import { sanitizeSingleLine, truncateText } from './sanitize.js';

const MAX_UPSTREAM_MESSAGE_CHARS = 2_048;
const MAX_ERROR_WARNINGS = 20;

export interface EvalServiceOptions {
  maxCodeBytes: number;
}

function mapObservation(observation: ScultaObservation): EvalResult {
  if (!observation.ok) {
    const reason = sanitizeSingleLine(observation.warnings.join('; ') || observation.text || '未知原因');
    throw new ScultaConnectorError(
      'SCRIPT_ERROR',
      `脚本执行未通过校验：${truncateText(reason, MAX_UPSTREAM_MESSAGE_CHARS)}`,
      {
        details: {
          ok: false,
          warnings: observation.warnings.slice(0, MAX_ERROR_WARNINGS),
          text: truncateText(observation.text, MAX_UPSTREAM_MESSAGE_CHARS),
        },
      },
    );
  }
  return {
    ok: true,
    booleanApproximate: observation.booleanApproximate,
    elapsedMs: observation.elapsedMs,
    text: observation.text,
    parts: observation.parts,
    diff: observation.diff,
    warnings: observation.warnings,
  };
}

/** eval 深模块：脚本大小校验、并发闸、上游观察映射与失败诊断收敛。 */
export class EvalService implements EvalServicePort {
  constructor(
    private readonly gateway: ScultaGateway,
    private readonly gate: ConcurrencyGate,
    private readonly options: EvalServiceOptions,
  ) {}

  async eval(userId: string, input: EvalInput, options?: GatewayCallOptions): Promise<EvalResult> {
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
    const observation = await this.gate.run(userId, () =>
      this.gateway.evalJson(
        {
          code: input.code,
          strict: input.strict ?? true,
          unit: input.unit,
          part: input.part,
        },
        options,
      ),
    );
    return mapObservation(observation);
  }
}
