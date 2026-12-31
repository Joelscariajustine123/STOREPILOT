import { PrismaClient } from '@prisma/client';
import type { DependencyStatus, HealthCheck } from '../modules/health/health.service.js';
import type { Logger } from '../common/logging/logger.js';

export type Database = PrismaClient;

export function createDatabase(databaseUrl: string, logger: Logger): Database {
  const prisma = new PrismaClient({
    datasources: { db: { url: databaseUrl } },
    log: [
      { emit: 'event', level: 'error' },
      { emit: 'event', level: 'warn' },
    ],
  });
  prisma.$on('error', (e) => logger.error({ target: e.target }, 'Database error'));
  prisma.$on('warn', (e) => logger.warn({ target: e.target }, 'Database warning'));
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
