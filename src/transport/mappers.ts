import type { EvalResult, ExportResult, InspectResult } from '../contracts/types.js';

/** 将 eval 领域结果映射为 MCP 工具返回的 snake_case 报文。 */
export function evalToJson(result: EvalResult): Record<string, unknown> {
  return {
    ok: result.ok,
    boolean_approximate: result.booleanApproximate,
    elapsed_ms: result.elapsedMs,
    text: result.text,
    parts: result.parts,
    diff: result.diff,
    warnings: result.warnings,
  };
}

/** 将 inspect 领域结果映射为 MCP 工具返回报文。 */
export function inspectToJson(result: InspectResult): Record<string, unknown> {
  return {
    topic: result.topic,
    spec: result.spec,
  };
}

/** 将 export 领域结果映射为 MCP 工具返回的 snake_case 报文。 */
export function exportToJson(result: ExportResult): Record<string, unknown> {
  return {
    download_url: result.downloadUrl,
    filename: result.filename,
    size_bytes: result.sizeBytes,
    format: result.format,
    expires_at: result.expiresAt,
    invariants: {
      watertight: result.invariants.watertight,
      non_manifold: result.invariants.nonManifold,
      verts: result.invariants.verts,
      faces: result.invariants.faces,
      exec_ms: result.invariants.execMs,
    },
  };
}
