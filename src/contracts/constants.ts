export const SCULTA_UNITS = ['m', 'cm', 'mm', 'um', 'in', 'ft'] as const;

export const SCULTA_EXPORT_FORMATS = ['glb', 'svg', 'step', '3mf', 'png'] as const;

export const SCULTA_SPEC_TOPICS = ['deform', 'curves', 'uv', 'normals', 'remesh', 'scene', 'stdlib', 'limits'] as const;

export const CODE_MAX_CHARS = 65_536;

export const PART_MAX_CHARS = 128;

export const RENDER_SIZE_MIN = 64;

export const RENDER_SIZE_MAX = 2_048;

export const RENDER_SIZE_DEFAULT = 512;

export const TOOL_DESCRIPTION_MAX_CHARS = 512;

export const MCP_SERVER_NAME = 'sculta-connector';

export const MCP_SERVER_VERSION = '0.1.0';

export const ARTIFACT_CONTENT_TYPES: Record<(typeof SCULTA_EXPORT_FORMATS)[number], string> = {
  glb: 'model/gltf-binary',
  svg: 'image/svg+xml',
  step: 'application/step',
  '3mf': 'model/3mf',
  png: 'image/png',
};

export const ARTIFACT_ID_BYTES = 16;

export const ARTIFACT_ID_PATTERN = /^[a-f0-9]{32}$/;
