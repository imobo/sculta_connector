import pino from 'pino';
import { afterEach, describe, expect, it } from 'vitest';

import type { FastifyInstance } from 'fastify';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { createTestConfig, type AppConfig } from '../../src/config/index.js';
import { evalOutputSchema, exportOutputSchema, inspectOutputSchema } from '../../src/contracts/schemas.js';
import type { FakeScultaGatewayOptions } from '../../src/adapters/sculta/fake-sculta-gateway.js';
import { createMcpApp } from '../../src/transport/mcp.js';
import { createTestContext, signAssertion, type TestContext } from '../helpers.js';

const logger = pino({ level: 'silent' });

interface RunningApp {
  context: TestContext;
  app: FastifyInstance;
  port: number;
  baseUrl: string;
}

const cleanups: Array<() => Promise<void>> = [];

async function startApp(
  overrides: Partial<AppConfig> = {},
  gatewayOptions: FakeScultaGatewayOptions = {},
): Promise<RunningApp> {
  const context = createTestContext(overrides, gatewayOptions);
  const app = await createMcpApp({
    config: context.config,
    logger,
    metrics: context.metrics,
    audit: context.audit,
    services: {
      evalService: context.evalService,
      inspectService: context.inspectService,
      exportService: context.exportService,
      artifactService: context.artifactService,
    },
    isReady: async () => true,
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  if (!address || typeof address === 'string') {
    throw new Error('无法获取测试端口');
  }
  cleanups.push(async () => {
    await app.close();
  });
  return { context, app, port: address.port, baseUrl: `http://127.0.0.1:${address.port}` };
}

async function connectClient(baseUrl: string, secret: string, token: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: {
      headers: {
        'x-internal-secret': secret,
        'x-user-assertion': token,
        'x-forwarded-proto': 'http',
      },
    },
  });
  const client = new Client({ name: 'sculta-connector-test', version: '1.0.0' });
  await client.connect(transport);
  cleanups.push(async () => {
    await client.close();
  });
  return client;
}

function textOf(result: unknown): string {
  const content = (result as { content: Array<{ type: string; text: string }> }).content;
  return content[0]?.text ?? '';
}

describe('MCP transport', () => {
  afterEach(async () => {
    while (cleanups.length > 0) {
      const cleanup = cleanups.pop();
      await cleanup?.();
    }
  });

  it('authenticates, lists tools, calls eval/inspect/export and downloads the artifact', async () => {
    const base = createTestConfig();
    const running = await startApp({
      metricsEnabled: true,
      artifact: { ...base.artifact, publicBaseUrl: undefined },
    });
    const token = await signAssertion({
      secret: running.context.config.auth.internalSecret,
      sub: 'user-1',
      aud: 'sculta',
    });
    const client = await connectClient(running.baseUrl, running.context.config.auth.internalSecret, token);

    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name).sort()).toEqual(['eval', 'export', 'inspect']);
    for (const tool of tools.tools) {
      expect(tool.inputSchema.additionalProperties, tool.name).toBe(false);
    }

    const inspectResult = await client.callTool({ name: 'inspect', arguments: { topic: 'deform' } });
    const inspectPayload = inspectOutputSchema.parse(JSON.parse(textOf(inspectResult)));
    expect(inspectPayload).toEqual({ topic: 'deform', spec: 'Sculta spec topic: deform' });

    const evalResult = await client.callTool({
      name: 'eval',
      arguments: { code: 'p = box(1, 1, 1)', unit: 'mm' },
    });
    const evalPayload = evalOutputSchema.parse(JSON.parse(textOf(evalResult)));
    expect(evalPayload.ok).toBe(true);
    expect(evalPayload.boolean_approximate).toBe(false);
    expect(evalPayload.elapsed_ms).toBe(1.25);
    expect(evalPayload.parts.p?.watertight).toBe(true);

    const exportResult = await client.callTool({
      name: 'export',
      arguments: { code: 'p = box(1, 1, 1)', format: 'glb' },
    });
    const exportPayload = exportOutputSchema.parse(JSON.parse(textOf(exportResult)));
    expect(exportPayload.filename).toBe('model.glb');
    expect(exportPayload.format).toBe('glb');
    expect(exportPayload.size_bytes).toBe(Buffer.byteLength('fake:glb:p = box(1, 1, 1)'));
    expect(exportPayload.expires_at).toBe('2026-12-25T11:00:00.000Z');
    expect(exportPayload.invariants).toEqual({
      watertight: true,
      non_manifold: 0,
      verts: 8,
      faces: 6,
      exec_ms: 1.5,
    });
    expect(exportPayload.download_url.startsWith(`${running.baseUrl}/artifacts/`)).toBe(true);

    const download = await fetch(exportPayload.download_url);
    expect(download.status).toBe(200);
    expect(download.headers.get('content-type')).toBe('model/gltf-binary');
    expect(download.headers.get('content-disposition')).toBe('attachment; filename="model.glb"');
    expect(await download.text()).toBe('fake:glb:p = box(1, 1, 1)');

    const tampered = await fetch(`${exportPayload.download_url}x`);
    expect(tampered.status).toBe(404);

    const parsedUrl = new URL(exportPayload.download_url);
    const repeatedQuery = await fetch(
      `${running.baseUrl}${parsedUrl.pathname}?exp=1&exp=2&sig=${parsedUrl.searchParams.get('sig')}`,
    );
    expect(repeatedQuery.status).toBe(404);

    expect(running.context.audit.events.some((event) => event.event === 'sculta_artifact_downloaded')).toBe(true);

    const metrics = await fetch(`${running.baseUrl}/metrics`);
    expect(metrics.status).toBe(200);
    expect(await metrics.text()).toContain('sculta_tool_calls_total');
  });

  it('rejects unauthenticated and wrong-audience requests', async () => {
    const running = await startApp();
    const secret = running.context.config.auth.internalSecret;
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });

    const noAuth = await fetch(`${running.baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    });
    expect(noAuth.status).toBe(401);
    expect(await noAuth.json()).toMatchObject({ code: 'AUTH_INVALID', message: '内部鉴权失败' });

    const noAssertion = await fetch(`${running.baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-secret': secret },
      body,
    });
    expect(noAssertion.status).toBe(401);
    expect(await noAssertion.json()).toMatchObject({ code: 'AUTH_INVALID', message: '缺少内部断言' });

    const wrongAudience = await signAssertion({ secret, aud: 'oa' });
    const rejected = await fetch(`${running.baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-internal-secret': secret,
        'x-user-assertion': wrongAudience,
      },
      body,
    });
    expect(rejected.status).toBe(401);
    expect(await rejected.json()).toMatchObject({ code: 'AUTH_INVALID' });

    const health = await fetch(`${running.baseUrl}/healthz`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: 'ok' });

    const ready = await fetch(`${running.baseUrl}/readyz`);
    expect(ready.status).toBe(200);
    expect(await ready.json()).toEqual({ status: 'ready' });

    const methodNotAllowed = await fetch(`${running.baseUrl}/mcp`, { method: 'GET' });
    expect(methodNotAllowed.status).toBe(405);
  });

  it('maps script failures and response budget violations to tool errors', async () => {
    const failing = await startApp(
      {},
      {
        evalJson: () => ({
          ok: false,
          booleanApproximate: false,
          elapsedMs: 1,
          text: 'bad geometry',
          parts: {},
          diff: '',
          warnings: ['WT!=ok'],
        }),
      },
    );
    const failingToken = await signAssertion({
      secret: failing.context.config.auth.internalSecret,
      sub: 'user-1',
      aud: 'sculta',
    });
    const failingClient = await connectClient(
      failing.baseUrl,
      failing.context.config.auth.internalSecret,
      failingToken,
    );
    const failedResult = await failingClient.callTool({ name: 'eval', arguments: { code: 'bad' } });
    expect(failedResult.isError).toBe(true);
    expect(textOf(failedResult)).toContain('SCRIPT_ERROR');
    expect(failedResult.structuredContent).toMatchObject({ code: 'SCRIPT_ERROR' });

    const base = createTestConfig();
    const oversize = await startApp(
      { mcp: { ...base.mcp, maxResponseBytes: 100 } },
      {
        evalJson: () => ({
          ok: true,
          booleanApproximate: false,
          elapsedMs: 1,
          text: 'x'.repeat(500),
          parts: {},
          diff: '',
          warnings: [],
        }),
      },
    );
    const oversizeToken = await signAssertion({
      secret: oversize.context.config.auth.internalSecret,
      sub: 'user-1',
      aud: 'sculta',
    });
    const oversizeClient = await connectClient(
      oversize.baseUrl,
      oversize.context.config.auth.internalSecret,
      oversizeToken,
    );
    const oversizeResult = await oversizeClient.callTool({ name: 'eval', arguments: { code: 'p = box(1,1,1)' } });
    expect(oversizeResult.isError).toBe(true);
    expect(oversizeResult.structuredContent).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(textOf(oversizeResult)).toContain('响应超出大小预算');
  });

  it('aborts a slow tool call at the MCP deadline', async () => {
    const base = createTestConfig();
    const slow = await startApp(
      { mcp: { ...base.mcp, callTimeoutMs: 20 } },
      {
        evalJson: () => new Promise(() => undefined),
      },
    );
    const token = await signAssertion({
      secret: slow.context.config.auth.internalSecret,
      sub: 'user-1',
      aud: 'sculta',
    });
    const client = await connectClient(slow.baseUrl, slow.context.config.auth.internalSecret, token);
    const result = await client.callTool({ name: 'eval', arguments: { code: 'p = box(1,1,1)' } });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ code: 'UPSTREAM_ERROR' });
    expect(textOf(result)).toContain('工具调用超时');
  });
});
