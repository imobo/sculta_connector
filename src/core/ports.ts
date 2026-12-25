import type {
  ArtifactCreateInput,
  ArtifactDownload,
  ArtifactRecord,
  EvalInput,
  EvalResult,
  ExportInput,
  ExportResult,
  InspectInput,
  InspectResult,
  ScultaBinaryResult,
  ScultaEvalBinaryRequest,
  ScultaEvalJsonRequest,
  ScultaHealth,
  ScultaObservation,
  ScultaSpecTopic,
} from '../contracts/types.js';

export interface AuditLogger {
  /** 持久化审计事件；实现必须自行吞掉存储故障，避免审计不可用中断业务。 */
  log(event: string, fields: Record<string, unknown>): void | Promise<void>;
}

export interface Clock {
  nowMs(): number;
  nowIso(): string;
}

export interface GatewayCallOptions {
  signal?: AbortSignal;
}

/** core 与 sculta-server 之间的 seam；生产与测试各有一个 adapter。 */
export interface ScultaGateway {
  health(options?: GatewayCallOptions): Promise<ScultaHealth>;
  spec(topic: ScultaSpecTopic | undefined, options?: GatewayCallOptions): Promise<string>;
  evalJson(request: ScultaEvalJsonRequest, options?: GatewayCallOptions): Promise<ScultaObservation>;
  evalBinary(request: ScultaEvalBinaryRequest, options?: GatewayCallOptions): Promise<ScultaBinaryResult>;
}

export interface ArtifactStore {
  put(input: ArtifactCreateInput & { createdAt: string; expiresAt: string }): Promise<ArtifactRecord>;
  get(id: string): Promise<(ArtifactRecord & { bytes: Buffer }) | null>;
  purgeExpired(nowMs: number): Promise<number>;
}

export interface ArtifactServicePort {
  create(input: ArtifactCreateInput): Promise<ArtifactRecord>;
  download(id: string, exp: number, sig: string): Promise<ArtifactDownload>;
  downloadUrl(record: ArtifactRecord, publicBaseUrl: string): string;
  purgeExpired(): Promise<number>;
}

export interface EvalServicePort {
  eval(userId: string, input: EvalInput, options?: GatewayCallOptions): Promise<EvalResult>;
}

export interface InspectServicePort {
  inspect(input: InspectInput, options?: GatewayCallOptions): Promise<InspectResult>;
}

export interface ExportServicePort {
  export(
    userId: string,
    input: ExportInput,
    options: { publicBaseUrl: string; signal?: AbortSignal },
  ): Promise<ExportResult>;
}
