import type {
  ScultaBinaryResult,
  ScultaEvalBinaryRequest,
  ScultaEvalJsonRequest,
  ScultaHealth,
  ScultaObservation,
  ScultaSpecTopic,
} from '../../contracts/types.js';
import type { GatewayCallOptions, ScultaGateway } from '../../core/ports.js';

export interface FakeScultaGatewayOptions {
  health?: ScultaHealth;
  spec?: (topic: ScultaSpecTopic | undefined) => string | Promise<string>;
  evalJson?: (request: ScultaEvalJsonRequest) => ScultaObservation | Promise<ScultaObservation>;
  evalBinary?: (request: ScultaEvalBinaryRequest) => ScultaBinaryResult | Promise<ScultaBinaryResult>;
}

export interface FakeGatewayCall {
  method: 'health' | 'spec' | 'evalJson' | 'evalBinary';
  request?: ScultaEvalJsonRequest | ScultaEvalBinaryRequest;
  topic?: ScultaSpecTopic;
  signal?: AbortSignal;
}

/**
 * 测试与本地开发用的 sculta-server 替身；与 HttpScultaGateway 满足同一 ScultaGateway 接口。
 * 记录每次调用参数，便于断言大小校验、默认值与超时信号。
 */
export class FakeScultaGateway implements ScultaGateway {
  readonly calls: FakeGatewayCall[] = [];

  constructor(private readonly options: FakeScultaGatewayOptions = {}) {}

  async health(options?: GatewayCallOptions): Promise<ScultaHealth> {
    this.calls.push({ method: 'health', signal: options?.signal });
    return this.options.health ?? { ok: true, version: '0.5.0', workers: 4 };
  }

  async spec(topic: ScultaSpecTopic | undefined, options?: GatewayCallOptions): Promise<string> {
    this.calls.push({ method: 'spec', topic, signal: options?.signal });
    if (this.options.spec) {
      return this.options.spec(topic);
    }
    return topic ? `Sculta spec topic: ${topic}` : 'Sculta-Pipe base spec';
  }

  async evalJson(request: ScultaEvalJsonRequest, options?: GatewayCallOptions): Promise<ScultaObservation> {
    this.calls.push({ method: 'evalJson', request, signal: options?.signal });
    if (this.options.evalJson) {
      return this.options.evalJson(request);
    }
    return {
      ok: true,
      booleanApproximate: false,
      elapsedMs: 1.25,
      text: 'OK',
      parts: { p: { watertight: true, non_manifold_edges: 0, verts: 8, faces: 6 } },
      diff: '',
      warnings: [],
    };
  }

  async evalBinary(request: ScultaEvalBinaryRequest, options?: GatewayCallOptions): Promise<ScultaBinaryResult> {
    this.calls.push({ method: 'evalBinary', request, signal: options?.signal });
    if (this.options.evalBinary) {
      return this.options.evalBinary(request);
    }
    return {
      bytes: Buffer.from(`fake:${request.format}:${request.code}`, 'utf8'),
      invariants: { watertight: true, nonManifold: 0, verts: 8, faces: 6, execMs: 1.5 },
    };
  }
}
