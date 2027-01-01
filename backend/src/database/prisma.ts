import type { PrismaClient } from '@prisma/client';
import { createPrismaClient } from './prisma-client.js';
import type { DependencyStatus, HealthCheck } from '../modules/health/health.service.js';
import type { Logger } from '../common/logging/logger.js';

export type Database = PrismaClient;

export function createDatabase(databaseUrl: string, logger: Logger): Database {
  const prisma = createPrismaClient(databaseUrl);
  // Event-based logging is typed only for clients built with `log` events; the adapter client
  // supports it at runtime, so the listener is attached through a narrow, documented cast.
  const events = prisma as unknown as {
    $on(event: 'error' | 'warn', handler: (e: { target?: string }) => void): void;
  };
  events.$on('error', (e) => logger.error({ target: e.target }, 'Database error'));
  events.$on('warn', (e) => logger.warn({ target: e.target }, 'Database warning'));
  return prisma;
}

/** Health check: a trivial round-trip. Errors are reported as 'down' without details. */
export function databaseHealthCheck(prisma: Database): HealthCheck {
  return {
    name: 'database',
    check: async (): Promise<DependencyStatus> => {
      await prisma.$queryRaw`SELECT 1`;
      return 'up';
    },
  };
}
