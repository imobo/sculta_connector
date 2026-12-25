import type { SCULTA_EXPORT_FORMATS, SCULTA_SPEC_TOPICS, SCULTA_UNITS } from './constants.js';

export type ScultaUnit = (typeof SCULTA_UNITS)[number];

export type ScultaExportFormat = (typeof SCULTA_EXPORT_FORMATS)[number];

export type ScultaSpecTopic = (typeof SCULTA_SPEC_TOPICS)[number];

/** sculta-server 返回的单个部件几何不变量；字段随上游版本扩展，按原样透传。 */
export type ScultaInvariants = Record<string, unknown>;

/** `/v1/eval format=json` 的观察结果。 */
export interface ScultaObservation {
  ok: boolean;
  booleanApproximate: boolean;
  elapsedMs: number;
  text: string;
  parts: Record<string, ScultaInvariants>;
  diff: string;
  warnings: string[];
}

/** 二进制导出的几何不变量，来自 `X-Sculta-*` 响应头。 */
export interface ScultaBinaryInvariants {
  watertight: boolean;
  nonManifold: number;
  verts: number;
  faces: number;
  execMs: number;
}

export interface ScultaBinaryResult {
  bytes: Buffer;
  invariants: ScultaBinaryInvariants;
}

export interface ScultaHealth {
  ok: boolean;
  version?: string;
  workers?: number;
}

/** 发往 sculta-server `/v1/eval format=json` 的请求体。 */
export interface ScultaEvalJsonRequest {
  code: string;
  strict: boolean;
  unit?: ScultaUnit;
  part?: string;
}

/** 发往 sculta-server `/v1/eval format=<ext>` 的二进制导出请求体。 */
export interface ScultaEvalBinaryRequest {
  code: string;
  strict: boolean;
  unit?: ScultaUnit;
  part?: string;
  format: ScultaExportFormat;
  size?: number;
}

export interface EvalInput {
  code: string;
  strict?: boolean;
  unit?: ScultaUnit;
  part?: string;
}

export interface EvalResult {
  ok: boolean;
  booleanApproximate: boolean;
  elapsedMs: number;
  text: string;
  parts: Record<string, ScultaInvariants>;
  diff: string;
  warnings: string[];
}

export interface InspectInput {
  topic?: ScultaSpecTopic;
}

export interface InspectResult {
  topic: ScultaSpecTopic | null;
  spec: string;
}

export interface ExportInput {
  code: string;
  strict?: boolean;
  unit?: ScultaUnit;
  part?: string;
  format: ScultaExportFormat;
  size?: number;
}

export interface ExportInvariants {
  watertight: boolean;
  nonManifold: number;
  verts: number;
  faces: number;
  execMs: number;
}

export interface ExportResult {
  downloadUrl: string;
  filename: string;
  sizeBytes: number;
  format: ScultaExportFormat;
  expiresAt: string;
  invariants: ExportInvariants;
}

export interface AssertionClaims {
  userId: string;
  jti: string;
  issuer: string;
  audience: string;
  expiresAt: number;
}

export interface ArtifactRecord {
  id: string;
  userId: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
  expiresAt: string;
}

export interface ArtifactCreateInput {
  userId: string;
  filename: string;
  contentType: string;
  bytes: Buffer;
}

export interface ArtifactDownload {
  artifactId: string;
  userId: string;
  filename: string;
  contentType: string;
  bytes: Buffer;
}
