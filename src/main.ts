import { readFileSync } from 'node:fs';

import { FileArtifactStore } from './adapters/artifact/file-artifact-store.js';
import { InMemoryArtifactStore } from './adapters/artifact/in-memory-artifact-store.js';
import { FakeScultaGateway } from './adapters/sculta/fake-sculta-gateway.js';
import { HttpScultaGateway } from './adapters/sculta/http-sculta-gateway.js';
import { loadConfig } from './config/index.js';
import { ArtifactService } from './core/artifact-service.js';
import { SystemClock } from './core/clock.js';
import { ConcurrencyGate } from './core/concurrency-gate.js';
import { EvalService } from './core/eval-service.js';
import { ExportService } from './core/export-service.js';
import { InspectService } from './core/inspect-service.js';
import type { ArtifactStore, ScultaGateway } from './core/ports.js';
import { PinoAuditLogger } from './observability/audit.js';
import { createLogger } from './observability/logger.js';
import { Metrics } from './observability/metrics.js';
import { startTracing } from './observability/tracing.js';
import { createMcpApp } from './transport/mcp.js';

// 就绪检查必须有界，否则 sculta-server 挂起时 /readyz 会一直等待而不是返回 503。
const READY_CHECK_TIMEOUT_MS = 2_000;

function tlsOptions(certFile?: string, keyFile?: string): { cert: Buffer; key: Buffer } | undefined {
  if (!certFile || !keyFile) {
    return undefined;
  }
  return {
    cert: readFileSync(certFile),
    key: readFileSync(keyFile),
  };
}

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config);
  const tracing = startTracing(config.tracing, logger);
  const metrics = new Metrics(config.metricsEnabled);
  const clock = new SystemClock();

  const gateway: ScultaGateway =
    config.sculta.adapter === 'fake'
      ? new FakeScultaGateway()
      : new HttpScultaGateway({
          baseUrl: config.sculta.baseUrl as string,
          requestTimeoutMs: config.sculta.requestTimeoutMs,
          maxResponseBytes: config.mcp.maxResponseBytes,
          maxBinaryBytes: config.artifact.maxBytes,
          logger,
        });
  const artifactStore: ArtifactStore =
    config.sculta.adapter === 'fake' ? new InMemoryArtifactStore() : new FileArtifactStore(config.artifact.dir);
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
  const audit = new PinoAuditLogger(logger);

  const isReady = async (): Promise<boolean> => {
    if (config.sculta.adapter === 'fake') {
      return true;
    }
    try {
      const health = await gateway.health({ signal: AbortSignal.timeout(READY_CHECK_TIMEOUT_MS) });
      return health.ok;
    } catch {
      return false;
    }
  };

  const app = await createMcpApp({
    config,
    logger,
    metrics,
    audit,
    services: { evalService, inspectService, exportService, artifactService },
    isReady,
    https: tlsOptions(config.mcp.tlsCertFile, config.mcp.tlsKeyFile),
  });

  await app.listen({ host: config.mcp.host, port: config.mcp.port });
  logger.info(
    {
      adapter: config.sculta.adapter,
      mcp_port: config.mcp.port,
      artifact_dir: config.artifact.dir,
    },
    'Sculta Connector 已启动',
  );

  const cleanupTimer = setInterval(() => {
    void artifactService
      .purgeExpired()
      .then((purged) => {
        if (purged > 0) {
          logger.info({ purged }, '清理过期产物');
        }
      })
      .catch((error: unknown) => {
        logger.error({ err: error }, '清理过期产物失败');
      });
  }, config.artifact.cleanupIntervalSeconds * 1_000);
  cleanupTimer.unref();

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.info({ signal }, '收到退出信号，开始优雅停机');
    const force = setTimeout(() => process.exit(1), config.shutdownTimeoutMs);
    force.unref();
    try {
      clearInterval(cleanupTimer);
      await app.close();
      await tracing.shutdown();
      clearTimeout(force);
      process.exit(0);
    } catch (error) {
      logger.error({ err: error }, '优雅停机失败');
      process.exit(1);
    }
  };

  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
}

bootstrap().catch((error: unknown) => {
  // 配置非法时 loadConfig 会再次抛错；这里必须兜底，避免原始启动错误被未处理拒绝掩盖。
  try {
    createLogger(loadConfig()).error({ err: error }, 'Sculta Connector 启动失败');
  } catch {
    const message = error instanceof Error ? error.message : '未知错误';
    process.stderr.write(`${JSON.stringify({ level: 'error', msg: 'Sculta Connector 启动失败', error: message })}\n`);
  }
  process.exit(1);
});
