import pino from 'pino';
import type { AppConfig } from '../../config/env.js';

/** Build the application logger. Sensitive headers are redacted. */
export function createLogger(config: Pick<AppConfig, 'LOG_LEVEL' | 'NODE_ENV'>) {
  return pino({
    level: config.LOG_LEVEL,
    base: { service: 'storepilot-backend' },
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.passwordHash', '*.token'],
      censor: '[REDACTED]',
    },
    ...(config.NODE_ENV === 'development' && {
      transport: { target: 'pino-pretty', options: { colorize: true } },
    }),
  });
}

export type Logger = ReturnType<typeof createLogger>;
