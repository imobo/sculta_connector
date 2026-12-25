import pino, { type Logger } from 'pino';

import type { AppConfig } from '../config/index.js';
import { REDACT_PATHS } from './redaction.js';

export function createLogger(config: AppConfig): Logger {
  return pino({
    level: config.logLevel,
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
    transport:
      config.logFormat === 'pretty'
        ? {
            target: 'pino-pretty',
            options: { colorize: true, translateTime: 'SYS:standard' },
          }
        : undefined,
  });
}
