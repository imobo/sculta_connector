import { describe, expect, it } from 'vitest';

import { TOOL_DESCRIPTION_MAX_CHARS } from '../../src/contracts/constants.js';
import { ERROR_CODES, ScultaConnectorError, toErrorBody } from '../../src/contracts/errors.js';
import {
  evalInputSchema,
  exportInputSchema,
  inspectInputSchema,
  TOOL_DEFINITIONS,
  toolJsonSchema,
} from '../../src/contracts/schemas.js';

describe('contracts', () => {
  it('applies eval defaults and accepts optional unit/part', () => {
    const parsed = evalInputSchema.parse({ code: 'p = box(1, 1, 1)', unit: 'mm', part: 'p' });
    expect(parsed.strict).toBe(true);
    expect(parsed.unit).toBe('mm');
    expect(parsed.part).toBe('p');
  });

  it('rejects unknown tool input keys', () => {
    expect(() => evalInputSchema.parse({ code: 'p = box(1, 1, 1)', unexpected: true })).toThrow();
    expect(() => inspectInputSchema.parse({ topic: 'deform', unexpected: true })).toThrow();
    expect(() => exportInputSchema.parse({ code: 'p = box(1, 1, 1)', format: 'glb', unexpected: true })).toThrow();
  });

  it('requires code and validates units/parts', () => {
    expect(() => evalInputSchema.parse({})).toThrow();
    expect(() => evalInputSchema.parse({ code: '' })).toThrow();
    expect(() => evalInputSchema.parse({ code: 'x', unit: 'km' })).toThrow();
    expect(() => evalInputSchema.parse({ code: 'x', part: 'p'.repeat(129) })).toThrow();
  });

  it('validates inspect topics', () => {
    expect(inspectInputSchema.parse({}).topic).toBeUndefined();
    expect(inspectInputSchema.parse({ topic: 'stdlib' }).topic).toBe('stdlib');
    expect(() => inspectInputSchema.parse({ topic: 'unknown' })).toThrow();
  });

  it('requires export format and bounds render size', () => {
    expect(() => exportInputSchema.parse({ code: 'x' })).toThrow();
    expect(() => exportInputSchema.parse({ code: 'x', format: 'obj' })).toThrow();
    const parsed = exportInputSchema.parse({ code: 'x', format: 'png', size: 1024 });
    expect(parsed.strict).toBe(true);
    expect(parsed.size).toBe(1024);
    expect(() => exportInputSchema.parse({ code: 'x', format: 'png', size: 63 })).toThrow();
    expect(() => exportInputSchema.parse({ code: 'x', format: 'png', size: 2049 })).toThrow();
  });

  it('derives object JSON Schema with additionalProperties=false', () => {
    for (const tool of TOOL_DEFINITIONS) {
      const schema = toolJsonSchema(tool);
      expect(schema.type, tool.name).toBe('object');
      expect(schema.additionalProperties, tool.name).toBe(false);
      expect(schema.properties, tool.name).toBeTypeOf('object');
    }
  });

  it('keeps tool descriptions within the MCP budget', () => {
    for (const tool of TOOL_DEFINITIONS) {
      expect(tool.description.length, tool.name).toBeLessThanOrEqual(TOOL_DESCRIPTION_MAX_CHARS);
    }
  });

  it('maps domain errors to HTTP metadata and safe bodies', () => {
    const error = new ScultaConnectorError('SCRIPT_LIMIT_EXCEEDED', '脚本语句数超过上限');
    expect(error.httpStatus).toBe(422);
    expect(error.retryable).toBe(false);
    expect(toErrorBody(error)).toEqual({
      code: 'SCRIPT_LIMIT_EXCEEDED',
      message: '脚本语句数超过上限',
      retryable: false,
    });
  });

  it('keeps the tool manifest stable', () => {
    const manifest = TOOL_DEFINITIONS.map((tool) => ({
      name: tool.name,
      description: tool.description,
      annotations: tool.annotations,
      inputSchema: toolJsonSchema(tool),
    }));
    expect(manifest).toMatchSnapshot();
  });

  it('keeps error codes stable', () => {
    expect(ERROR_CODES).toMatchSnapshot();
  });

  it('maps every error code to HTTP status and retryability', () => {
    const expected: Record<(typeof ERROR_CODES)[number], { status: number; retryable: boolean }> = {
      VALIDATION_ERROR: { status: 400, retryable: false },
      AUTH_INVALID: { status: 401, retryable: false },
      ARTIFACT_NOT_FOUND: { status: 404, retryable: false },
      SCRIPT_ERROR: { status: 422, retryable: false },
      SCRIPT_LIMIT_EXCEEDED: { status: 422, retryable: false },
      RATE_LIMITED: { status: 429, retryable: true },
      UPSTREAM_BUSY: { status: 503, retryable: true },
      UPSTREAM_ERROR: { status: 502, retryable: true },
      CONNECTOR_UNAVAILABLE: { status: 503, retryable: true },
    };

    for (const code of ERROR_CODES) {
      const error = new ScultaConnectorError(code, code);
      expect(error.httpStatus, code).toBe(expected[code].status);
      expect(error.retryable, code).toBe(expected[code].retryable);
      expect(toErrorBody(error)).toMatchObject({ code, retryable: expected[code].retryable });
    }
  });
});
