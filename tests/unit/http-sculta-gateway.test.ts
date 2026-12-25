import { afterEach, describe, expect, it, vi } from 'vitest';

import { HttpScultaGateway } from '../../src/adapters/sculta/http-sculta-gateway.js';

const baseUrl = 'http://sculta.local:8080/';

type FetchHandler = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

function mockFetch(handler: FetchHandler) {
  return vi.fn(handler);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const observation = {
  ok: true,
  boolean_approximate: false,
  elapsed_ms: 1.25,
  text: 'OK',
  parts: { p: { watertight: true, non_manifold_edges: 0, verts: 8, faces: 6 } },
  diff: '',
  warnings: [],
};

describe('HttpScultaGateway', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('checks health and tolerates malformed or failing health responses', async () => {
    const fetchMock = mockFetch(async () => jsonResponse({ status: 'ok', version: '0.5.0', workers: 4 }));
    vi.stubGlobal('fetch', fetchMock);
    const gateway = new HttpScultaGateway({ baseUrl, requestTimeoutMs: 5_000 });
    await expect(gateway.health()).resolves.toEqual({ ok: true, version: '0.5.0', workers: 4 });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://sculta.local:8080/health');

    vi.stubGlobal(
      'fetch',
      mockFetch(async () => jsonResponse({ status: 'degraded' })),
    );
    await expect(gateway.health()).resolves.toMatchObject({ ok: false });

    vi.stubGlobal(
      'fetch',
      mockFetch(async () => jsonResponse({}, 500)),
    );
    await expect(gateway.health()).resolves.toEqual({ ok: false });

    vi.stubGlobal(
      'fetch',
      mockFetch(async () => new Response('not-json', { status: 200 })),
    );
    await expect(gateway.health()).resolves.toEqual({ ok: false });
  });

  it('fetches the base spec and topic spec', async () => {
    const fetchMock = mockFetch(async () => new Response('spec text', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const gateway = new HttpScultaGateway({ baseUrl, requestTimeoutMs: 5_000 });

    await expect(gateway.spec(undefined)).resolves.toBe('spec text');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://sculta.local:8080/spec');

    await expect(gateway.spec('deform')).resolves.toBe('spec text');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('http://sculta.local:8080/spec?topic=deform');
  });

  it('posts eval json with content-length and maps the observation contract', async () => {
    const fetchMock = mockFetch(async () => jsonResponse(observation));
    vi.stubGlobal('fetch', fetchMock);
    const gateway = new HttpScultaGateway({ baseUrl, requestTimeoutMs: 5_000 });

    const result = await gateway.evalJson({ code: 'p = box(1,1,1)', strict: true, unit: 'mm', part: 'p' });
    expect(result).toEqual({
      ok: true,
      booleanApproximate: false,
      elapsedMs: 1.25,
      text: 'OK',
      parts: observation.parts,
      diff: '',
      warnings: [],
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://sculta.local:8080/v1/eval');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers['content-type']).toBe('application/json');
    const body = Buffer.from(init.body as Buffer).toString('utf8');
    expect(headers['content-length']).toBe(String(Buffer.byteLength(body)));
    expect(JSON.parse(body)).toEqual({
      code: 'p = box(1,1,1)',
      strict: true,
      format: 'json',
      unit: 'mm',
      part: 'p',
    });
  });

  it('rejects malformed json observations as upstream contract failures', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch(async () => jsonResponse({ ok: 'yes' })),
    );
    const gateway = new HttpScultaGateway({ baseUrl, requestTimeoutMs: 5_000 });
    await expect(gateway.evalJson({ code: 'x', strict: true })).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' });
  });

  it('parses binary export bytes and invariant headers', async () => {
    const fetchMock = mockFetch(
      async () =>
        new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: {
            'x-sculta-exec-ms': '12.34',
            'x-sculta-watertight': 'true',
            'x-sculta-nonmanifold': '0',
            'x-sculta-verts': '8',
            'x-sculta-faces': '6',
          },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const gateway = new HttpScultaGateway({ baseUrl, requestTimeoutMs: 5_000 });

    const result = await gateway.evalBinary({ code: 'p = box(1,1,1)', strict: true, format: 'png', size: 512 });
    expect(Array.from(result.bytes)).toEqual([1, 2, 3]);
    expect(result.invariants).toEqual({ watertight: true, nonManifold: 0, verts: 8, faces: 6, execMs: 12.34 });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(Buffer.from(init.body as Buffer).toString('utf8'))).toEqual({
      code: 'p = box(1,1,1)',
      strict: true,
      format: 'png',
      size: 512,
    });
  });

  it('rejects binary responses missing or malformed invariant headers', async () => {
    const gateway = new HttpScultaGateway({ baseUrl, requestTimeoutMs: 5_000 });
    vi.stubGlobal(
      'fetch',
      mockFetch(async () => new Response(new Uint8Array([1]), { status: 200 })),
    );
    await expect(gateway.evalBinary({ code: 'x', strict: true, format: 'glb' })).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
    });

    vi.stubGlobal(
      'fetch',
      mockFetch(
        async () =>
          new Response(new Uint8Array([1]), {
            status: 200,
            headers: {
              'x-sculta-watertight': 'true',
              'x-sculta-nonmanifold': '0',
              'x-sculta-verts': 'abc',
              'x-sculta-faces': '6',
            },
          }),
      ),
    );
    await expect(gateway.evalBinary({ code: 'x', strict: true, format: 'glb' })).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
    });
  });

  it('rejects oversized upstream responses before reading them into memory', async () => {
    const gateway = new HttpScultaGateway({
      baseUrl,
      requestTimeoutMs: 5_000,
      maxResponseBytes: 10,
      maxBinaryBytes: 4,
    });

    vi.stubGlobal(
      'fetch',
      mockFetch(
        async () =>
          new Response(JSON.stringify(observation), {
            status: 200,
            headers: { 'content-type': 'application/json', 'content-length': '999' },
          }),
      ),
    );
    await expect(gateway.evalJson({ code: 'x', strict: true })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: { max_response_bytes: 10 },
    });

    vi.stubGlobal(
      'fetch',
      mockFetch(async () => new Response('spec text', { status: 200, headers: { 'content-length': '999' } })),
    );
    await expect(gateway.spec(undefined)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: { max_response_bytes: 10 },
    });

    const binaryHeaders = {
      'content-length': '5',
      'x-sculta-watertight': 'true',
      'x-sculta-nonmanifold': '0',
      'x-sculta-verts': '8',
      'x-sculta-faces': '6',
    };
    vi.stubGlobal(
      'fetch',
      mockFetch(async () => new Response(new Uint8Array([1, 2, 3, 4, 5]), { status: 200, headers: binaryHeaders })),
    );
    await expect(gateway.evalBinary({ code: 'x', strict: true, format: 'glb' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: { max_artifact_bytes: 4 },
    });

    // 缺少 Content-Length 时在读取后兜底拦截。
    vi.stubGlobal(
      'fetch',
      mockFetch(
        async () =>
          new Response(new Uint8Array([1, 2, 3, 4, 5]), {
            status: 200,
            headers: {
              'x-sculta-watertight': 'true',
              'x-sculta-nonmanifold': '0',
              'x-sculta-verts': '8',
              'x-sculta-faces': '6',
            },
          }),
      ),
    );
    await expect(gateway.evalBinary({ code: 'x', strict: true, format: 'glb' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: { max_artifact_bytes: 4 },
    });
  });

  it('maps upstream status codes and error messages to structured errors', async () => {
    const gateway = new HttpScultaGateway({ baseUrl, requestTimeoutMs: 5_000 });

    vi.stubGlobal(
      'fetch',
      mockFetch(async () => jsonResponse({ ok: false, error: 'maximum statement limit (1024) exceeded' }, 422)),
    );
    await expect(gateway.evalJson({ code: 'x', strict: true })).rejects.toMatchObject({
      code: 'SCRIPT_LIMIT_EXCEEDED',
      details: { upstream_error: 'maximum statement limit (1024) exceeded' },
    });

    vi.stubGlobal(
      'fetch',
      mockFetch(async () => jsonResponse({ ok: false, error: 'SCULTA_BOOLEAN_APPROXIMATE: request format=json' }, 422)),
    );
    await expect(gateway.evalBinary({ code: 'x', strict: true, format: 'glb' })).rejects.toMatchObject({
      code: 'SCRIPT_ERROR',
      message: expect.stringContaining('布尔运算结果近似'),
    });

    vi.stubGlobal(
      'fetch',
      mockFetch(async () => jsonResponse({ ok: false, error: 'line 2: bad op' }, 422)),
    );
    await expect(gateway.evalJson({ code: 'x', strict: true })).rejects.toMatchObject({
      code: 'SCRIPT_ERROR',
      message: '脚本执行失败：line 2: bad op',
    });

    vi.stubGlobal(
      'fetch',
      mockFetch(async () => jsonResponse({ ok: false, error: 'worker queue saturated' }, 503)),
    );
    await expect(gateway.evalJson({ code: 'x', strict: true })).rejects.toMatchObject({ code: 'UPSTREAM_BUSY' });

    vi.stubGlobal(
      'fetch',
      mockFetch(async () => jsonResponse({ error: 'bad request' }, 400)),
    );
    await expect(gateway.evalJson({ code: 'x', strict: true })).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
      details: { upstream_status: 400 },
    });

    vi.stubGlobal(
      'fetch',
      mockFetch(async () => jsonResponse({ error: 'too large' }, 413)),
    );
    await expect(gateway.evalJson({ code: 'x', strict: true })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    vi.stubGlobal(
      'fetch',
      mockFetch(async () => jsonResponse({ error: 'unknown topic' }, 400)),
    );
    await expect(gateway.spec('deform')).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' });
  });

  it('maps network failures and timeouts to retryable upstream errors', async () => {
    const gateway = new HttpScultaGateway({ baseUrl, requestTimeoutMs: 5_000 });
    vi.stubGlobal(
      'fetch',
      mockFetch(async () => {
        throw new Error('ECONNREFUSED');
      }),
    );
    await expect(gateway.health()).rejects.toMatchObject({ code: 'UPSTREAM_ERROR', retryable: true });

    const slowGateway = new HttpScultaGateway({ baseUrl, requestTimeoutMs: 20 });
    vi.stubGlobal(
      'fetch',
      mockFetch(
        (_input: unknown, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
          }),
      ),
    );
    await expect(slowGateway.health()).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
      message: expect.stringContaining('请求超时'),
    });

    const controller = new AbortController();
    const abortedGateway = new HttpScultaGateway({ baseUrl, requestTimeoutMs: 5_000 });
    const pending = abortedGateway.health({ signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
      message: expect.stringContaining('工具调用超时'),
    });
  });
});
