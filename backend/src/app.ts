import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { pinoHttp } from 'pino-http';
import type { AppConfig } from './config/env.js';
import type { Logger } from './common/logging/logger.js';
import { errorHandler, notFoundHandler } from './common/middleware/error-handler.js';
import { HealthController } from './modules/health/health.controller.js';
import { HealthService, type HealthCheck } from './modules/health/health.service.js';
import { createHealthRouter } from './modules/health/health.routes.js';

export const API_PREFIX = '/api/v1';

export interface AppDependencies {
  healthChecks?: HealthCheck[];
}

/** Builds the Express application without starting a listener (testable). */
export function createApp(config: AppConfig, logger: Logger, deps: AppDependencies = {}): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Nginx reverse proxy in front of the API

  app.use(helmet());
  app.use(
    cors({
      origin: config.CORS_ORIGINS,
      credentials: true,
    }),
  );
  app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === `${API_PREFIX}/health` } }));
  app.use(express.json({ limit: '1mb' }));

  app.use(
    rateLimit({
      windowMs: config.RATE_LIMIT_WINDOW_MS,
      limit: config.RATE_LIMIT_MAX,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: { code: 'RATE_LIMITED', message: 'Too many requests, please try again later' } },
    }),
  );

  const healthController = new HealthController(new HealthService(deps.healthChecks ?? []));
  app.use(API_PREFIX, createHealthRouter(healthController));

  app.use(notFoundHandler());
  app.use(errorHandler(logger));

  return app;
}
