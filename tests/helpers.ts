import { SignJWT } from 'jose';

import { InMemoryArtifactStore } from '../src/adapters/artifact/in-memory-artifact-store.js';
import { FakeScultaGateway, type FakeScultaGatewayOptions } from '../src/adapters/sculta/fake-sculta-gateway.js';
import { createTestConfig, type AppConfig } from '../src/config/index.js';
import { ArtifactService } from '../src/core/artifact-service.js';
import { ConcurrencyGate } from '../src/core/concurrency-gate.js';
import { EvalService } from '../src/core/eval-service.js';
import { ExportService } from '../src/core/export-service.js';
import { InspectService } from '../src/core/inspect-service.js';
import type { AuditLogger, Clock } from '../src/core/ports.js';
import { Metrics } from '../src/observability/metrics.js';

export class TestClock implements Clock {
  current = new Date('2026-12-25T10:00:00.000Z').getTime();

  nowMs(): number {
    return this.current;
  }

  nowIso(): string {
    return new Date(this.current).toISOString();
  }

  advance(ms: number): void {
    this.current += ms;
  }
}

export class RecordingAudit implements AuditLogger {
  readonly events: Array<{ event: string; fields: Record<string, unknown> }> = [];

  log(event: string, fields: Record<string, unknown>): void {
    this.events.push({ event, fields });
  }
}

export interface TestContext {
  config: AppConfig;
  clock: TestClock;
  audit: RecordingAudit;
  metrics: Metrics;
  gateway: FakeScultaGateway;
  artifactStore: InMemoryArtifactStore;
  artifactService: ArtifactService;
  gate: ConcurrencyGate;
  evalService: EvalService;
  inspectService: InspectService;
  exportService: ExportService;
}

export function createTestContext(
  overrides: Partial<AppConfig> = {},
  gatewayOptions: FakeScultaGatewayOptions = {},
): TestContext {
  const config = createTestConfig(overrides);
  const clock = new TestClock();
  const audit = new RecordingAudit();
  const metrics = new Metrics(false);
  const gateway = new FakeScultaGateway(gatewayOptions);
  const artifactStore = new InMemoryArtifactStore();
  const artifactService = new ArtifactService(artifactStore, clock, {
    ttlSeconds: config.artifact.ttlSeconds,
    maxBytes: config.artifact.maxBytes,
    signingSecret: config.auth.internalSecret,
  });
  const gate = new ConcurrencyGate({
    perUserMax: config.sculta.perUserConcurrency,
    globalMax: config.sculta.globalMaxConcurrency,
  });
  const evalService = new EvalService(gateway, gate, { maxCodeBytes: config.sculta.maxCodeBytes });
  const inspectService = new InspectService(gateway);
  const exportService = new ExportService(gateway, gate, artifactService, {
    maxCodeBytes: config.sculta.maxCodeBytes,
  });

  return {
    config,
    clock,
    audit,
    metrics,
    gateway,
    artifactStore,
    artifactService,
    gate,
    evalService,
    inspectService,
    exportService,
  };
}

export async function signAssertion(options: {
  secret: string;
  sub?: string;
  aud?: string;
  iss?: string;
  jti?: string;
  expiresInSeconds?: number;
  issuedAt?: number;
}): Promise<string> {
  const now = options.issuedAt ?? Math.floor(Date.now() / 1_000);
  const expiresIn = options.expiresInSeconds ?? 60;
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(options.sub ?? 'user-1')
    .setAudience(options.aud ?? 'sculta')
    .setIssuer(options.iss ?? 'cham-rag')
    .setJti(options.jti ?? 'jti-1')
    .setIssuedAt(now)
    .setExpirationTime(now + expiresIn)
    .sign(new TextEncoder().encode(options.secret));
}

export function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
