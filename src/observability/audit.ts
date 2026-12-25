import type { Logger } from 'pino';

import type { AuditLogger } from '../core/ports.js';

export class PinoAuditLogger implements AuditLogger {
  constructor(private readonly logger: Logger) {}

  log(event: string, fields: Record<string, unknown>): void {
    this.logger.info({ event, ...fields }, 'audit');
  }
}
