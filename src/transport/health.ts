import type { FastifyInstance } from 'fastify';

import type { Metrics } from '../observability/metrics.js';

export interface HealthOptions {
  isReady: () => Promise<boolean>;
  metrics: Metrics;
  metricsEnabled: boolean;
}

export function registerHealthRoutes(app: FastifyInstance, options: HealthOptions): void {
  app.get('/healthz', async () => ({ status: 'ok' }));

  app.get('/readyz', async (_req, reply) => {
    const ready = await options.isReady();
    return reply.code(ready ? 200 : 503).send({ status: ready ? 'ready' : 'not_ready' });
  });

  if (options.metricsEnabled) {
    app.get('/metrics', async (_req, reply) => {
      reply.type(options.metrics.registry.contentType);
      return options.metrics.registry.metrics();
    });
  }
}
