import { describe, expect, it } from 'vitest';

import { createTestContext } from '../helpers.js';

describe('InspectService', () => {
  it('returns the base spec when no topic is given', async () => {
    const context = createTestContext();
    const result = await context.inspectService.inspect({});
    expect(result).toEqual({ topic: null, spec: 'Sculta-Pipe base spec' });
    expect(context.gateway.calls[0]).toMatchObject({ method: 'spec', topic: undefined });
  });

  it('returns the requested topic spec', async () => {
    const context = createTestContext({}, { spec: (topic) => `spec:${topic}` });
    const result = await context.inspectService.inspect({ topic: 'deform' });
    expect(result).toEqual({ topic: 'deform', spec: 'spec:deform' });
    expect(context.gateway.calls[0]).toMatchObject({ method: 'spec', topic: 'deform' });
  });
});
