import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { createLogger } from './common/logging/logger.js';
import { createDatabase, databaseHealthCheck } from './database/prisma.js';
import { SERVICE_VERSION } from './config/package-info.js';

function main(): void {
  const config = loadConfig();
  const logger = createLogger(config);

  const prisma = config.DATABASE_URL ? createDatabase(config.DATABASE_URL, logger) : undefined;
  const app = createApp(config, logger, {
    version: SERVICE_VERSION,
    ...(prisma && { db: prisma }),
    healthChecks: prisma ? [databaseHealthCheck(prisma)] : [{ name: 'database', check: async () => 'not_configured' }],
  });

  const server = app.listen(config.PORT, () => {
    logger.info({ port: config.PORT, env: config.NODE_ENV, docs: config.ENABLE_API_DOCS }, 'StorePilot API listening');
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down');
    server.close(async (err) => {
      if (prisma) await prisma.$disconnect().catch(() => undefined);
      if (err) {
        logger.error({ err }, 'Error during shutdown');
        process.exit(1);
      }
      process.exit(0);
    });
    // Force exit if connections do not drain in time.
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

try {
  main();
} catch (err) {
  // Configuration errors are printed without a stack for readability.
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
