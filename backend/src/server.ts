import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { createLogger } from './common/logging/logger.js';

function main(): void {
  const config = loadConfig();
  const logger = createLogger(config);
  const app = createApp(config, logger);

  const server = app.listen(config.PORT, () => {
    logger.info({ port: config.PORT, env: config.NODE_ENV }, 'StorePilot API listening');
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    server.close((err) => {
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
