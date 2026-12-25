import { z } from 'zod';

import {
  CODE_MAX_CHARS,
  PART_MAX_CHARS,
  RENDER_SIZE_MAX,
  RENDER_SIZE_MIN,
  SCULTA_EXPORT_FORMATS,
  SCULTA_SPEC_TOPICS,
  SCULTA_UNITS,
} from './constants.js';

const codeSchema = z.string().min(1).max(CODE_MAX_CHARS);
const partSchema = z.string().min(1).max(PART_MAX_CHARS);
const unitSchema = z.enum(SCULTA_UNITS);
const formatSchema = z.enum(SCULTA_EXPORT_FORMATS);
const renderSizeSchema = z.number().int().min(RENDER_SIZE_MIN).max(RENDER_SIZE_MAX);

export const evalInputSchema = z
  .object({
    code: codeSchema,
    strict: z.boolean().default(true),
    unit: unitSchema.optional(),
    part: partSchema.optional(),
  })
  .strict();

export const inspectInputSchema = z
  .object({
    topic: z.enum(SCULTA_SPEC_TOPICS).optional(),
  })
  .strict();

export const exportInputSchema = z
  .object({
    code: codeSchema,
    strict: z.boolean().default(true),
    unit: unitSchema.optional(),
    part: partSchema.optional(),
    format: formatSchema,
    size: renderSizeSchema.describe('PNG 渲染尺寸（像素），默认 512；仅 png 生效').optional(),
  })
  .strict();

export const scultaInvariantsSchema = z.record(z.string(), z.unknown());

export const evalOutputSchema = z.object({
  ok: z.boolean(),
  boolean_approximate: z.boolean(),
  elapsed_ms: z.number(),
  text: z.string(),
  parts: z.record(z.string(), scultaInvariantsSchema),
  diff: z.string(),
  warnings: z.array(z.string()),
});

export const inspectOutputSchema = z.object({
  topic: z.enum(SCULTA_SPEC_TOPICS).nullable(),
  spec: z.string(),
});

export const exportInvariantsSchema = z.object({
  watertight: z.boolean(),
  non_manifold: z.number().int(),
  verts: z.number().int(),
  faces: z.number().int(),
  exec_ms: z.number(),
});

export const exportOutputSchema = z.object({
  download_url: z.string(),
  filename: z.string(),
  size_bytes: z.number().int(),
  format: formatSchema,
  expires_at: z.string(),
  invariants: exportInvariantsSchema,
});

export const errorBodySchema = z.object({
  code: z.string(),
  message: z.string(),
  retryable: z.boolean(),
  details: z.record(z.string(), z.unknown()).optional(),
});

export type EvalInputContract = z.infer<typeof evalInputSchema>;
export type InspectInputContract = z.infer<typeof inspectInputSchema>;
export type ExportInputContract = z.infer<typeof exportInputSchema>;
export type EvalOutputContract = z.infer<typeof evalOutputSchema>;
export type InspectOutputContract = z.infer<typeof inspectOutputSchema>;
export type ExportOutputContract = z.infer<typeof exportOutputSchema>;

export type ToolName = 'eval' | 'inspect' | 'export';

export interface ToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

export const TOOL_DEFINITIONS = [
  {
    name: 'eval',
    description:
      '执行 Sculta-Pipe 脚本并返回观察文本、部件几何不变量、差异与警告；strict 默认开启，失败自动回滚；不导出二进制文件。Sculta-Pipe 语法可用 inspect 获取。',
    inputSchema: evalInputSchema,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    } satisfies ToolAnnotations,
  },
  {
    name: 'inspect',
    description:
      '只读获取 Sculta-Pipe 语言规范：不传 topic 返回基础速查；传 topic 返回 deform、curves、uv、normals、remesh、scene、stdlib 或 limits 领域规范。',
    inputSchema: inspectInputSchema,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    } satisfies ToolAnnotations,
  },
  {
    name: 'export',
    description:
      '执行 Sculta-Pipe 脚本并导出 glb、svg、step、3mf 或 png 产物；返回带时效的下载链接、文件名、字节数与几何不变量，不在响应中内联二进制。',
    inputSchema: exportInputSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    } satisfies ToolAnnotations,
  },
] as const;

export function toolJsonSchema(tool: (typeof TOOL_DEFINITIONS)[number]): Record<string, unknown> {
  return z.toJSONSchema(tool.inputSchema, { io: 'input' }) as Record<string, unknown>;
}
