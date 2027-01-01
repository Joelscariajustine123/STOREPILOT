import { createPlatformRouter } from './modules/platform/platform.routes.js';
import { PlatformService } from './modules/platform/platform.service.js';
import { authenticatePlatform } from './modules/platform/platform.middleware.js';
import cors from 'cors';
import express, { type Express, type RequestHandler } from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import { pinoHttp } from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import type { AppConfig } from './config/env.js';
import { durationToSeconds } from './config/duration.js';
import { API_PREFIX, PLATFORM_AUDIENCE, PLATFORM_TOKEN_TTL } from './config/constants.js';
import type { Logger } from './common/logging/logger.js';
import { errorHandler, notFoundHandler } from './common/middleware/error-handler.js';
import { authenticate as authenticateMiddleware } from './common/middleware/authorization.js';
import type { Database } from './database/prisma.js';
import { createOcrRouter } from './modules/ocr/ocr.routes.js';
import { BranchesService } from './modules/branches/branches.service.js';
import { createBranchesRouter } from './modules/branches/branches.routes.js';
import { TransfersService } from './modules/transfers/transfers.service.js';
import { createTransfersRouter } from './modules/transfers/transfers.routes.js';
import { TesseractEngine, type OcrEngine } from './modules/ocr/ocr.engine.js';
import { HealthController } from './modules/health/health.controller.js';
import { HealthService, type HealthCheck } from './modules/health/health.service.js';
import { createHealthRouter } from './modules/health/health.routes.js';
import { AuditService } from './modules/audit/audit.service.js';
import { AccessTokenService } from './modules/auth/access-token.js';
import { AuthService } from './modules/auth/auth.service.js';
import { AuthController } from './modules/auth/auth.controller.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { UsersService } from './modules/users/users.service.js';
import { UsersController } from './modules/users/users.controller.js';
import { createUsersRouter } from './modules/users/users.routes.js';
import { ProductsService } from './modules/products/products.service.js';
import { createProductsRouter } from './modules/products/products.routes.js';
import { InventoryService } from './modules/inventory/inventory.service.js';
import { createInventoryRouter } from './modules/inventory/inventory.routes.js';
import { SuppliersService } from './modules/suppliers/suppliers.service.js';
import { createSuppliersRouter } from './modules/suppliers/suppliers.routes.js';
import { PurchasesService } from './modules/purchases/purchases.service.js';
import { createPurchasesRouter } from './modules/purchases/purchases.routes.js';
import { CustomersService } from './modules/customers/customers.service.js';
import { createCustomersRouter } from './modules/customers/customers.routes.js';
import { CashRegistersService } from './modules/finance/cash-registers.service.js';
import { ExpensesService } from './modules/finance/expenses.service.js';
import { ReportsService } from './modules/finance/reports.service.js';
import { createFinanceRouter } from './modules/finance/finance.routes.js';
import { SyncService } from './modules/sync/sync.service.js';
import { createSyncRouter } from './modules/sync/sync.routes.js';
import { buildOpenApiDocument } from './docs/openapi.js';

export { API_PREFIX };

export interface AppDependencies {
  /** Enables persistence-backed modules (auth, users). */
  db?: Database;
  /** Invoice OCR engine. Defaults to the Tesseract command-line program. */
  ocr?: OcrEngine;
  healthChecks?: HealthCheck[];
  version?: string;
}

/** Builds the Express application without starting a listener (testable). */
export function createApp(config: AppConfig, logger: Logger, deps: AppDependencies = {}): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Nginx reverse proxy in front of the API

  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGINS, credentials: true }));
  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id'];
        const id = typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url === `${API_PREFIX}/health` },
    }),
  );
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

  if (config.ENABLE_API_DOCS) {
    const doc = buildOpenApiDocument(deps.version ?? '0.0.0');
    app.get(`${API_PREFIX}/openapi.json`, (_req, res) => res.json(doc));
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(doc));
  }

  const healthController = new HealthController(new HealthService(deps.healthChecks ?? []));
  app.use(API_PREFIX, createHealthRouter(healthController));

  if (deps.db) {
    mountPersistenceModules(app, config, deps.db, deps.ocr);
  }

  app.use(notFoundHandler());
  app.use(errorHandler(logger));

  return app;
}

function mountPersistenceModules(app: Express, config: AppConfig, db: Database, ocr?: OcrEngine): void {
  if (!config.JWT_ACCESS_SECRET) {
    throw new Error('JWT_ACCESS_SECRET is required when a database is configured');
  }

  const tokens = new AccessTokenService(
    config.JWT_ACCESS_SECRET,
    config.JWT_ACCESS_TTL,
    durationToSeconds(config.JWT_ACCESS_TTL),
  );
  const audit = new AuditService(db);
  const authenticate: RequestHandler = authenticateMiddleware(db, tokens);

  const authService = new AuthService(db, tokens, audit, {
    refreshTtlSeconds: durationToSeconds(config.REFRESH_TOKEN_TTL),
    maxFailedLogins: config.MAX_FAILED_LOGINS,
    lockoutMinutes: config.LOCKOUT_MINUTES,
  });
  app.use(
    API_PREFIX,
    createAuthRouter({
      controller: new AuthController(authService),
      authenticate,
      loginRateLimitMax: config.AUTH_RATE_LIMIT_MAX,
    }),
  );

  // Platform operators: separate token audience and a shorter login lifetime than tenant sessions.
  const adminTokens = new AccessTokenService(
    config.JWT_ACCESS_SECRET,
    PLATFORM_TOKEN_TTL,
    durationToSeconds(PLATFORM_TOKEN_TTL),
    PLATFORM_AUDIENCE,
  );
  const platformService = new PlatformService(db, adminTokens, audit, {
    maxFailedLogins: config.MAX_FAILED_LOGINS,
    lockoutMinutes: config.LOCKOUT_MINUTES,
  });
  app.use(
    API_PREFIX,
    createPlatformRouter({
      service: platformService,
      authenticate: authenticatePlatform(platformService, adminTokens),
      loginRateLimitMax: config.AUTH_RATE_LIMIT_MAX,
    }),
  );

  const usersService = new UsersService(db, audit);
  app.use(API_PREFIX, createUsersRouter(new UsersController(usersService), authenticate));

  const productsService = new ProductsService(db, audit);
  app.use(API_PREFIX, createProductsRouter(productsService, authenticate));

  const inventoryService = new InventoryService(db, audit);
  app.use(API_PREFIX, createInventoryRouter(inventoryService, authenticate));

  app.use(API_PREFIX, createSuppliersRouter(new SuppliersService(db, audit), authenticate));
  app.use(API_PREFIX, createPurchasesRouter(new PurchasesService(db, audit), authenticate));
  app.use(API_PREFIX, createCustomersRouter(new CustomersService(db, audit), authenticate));
  app.use(
    API_PREFIX,
    createFinanceRouter(
      {
        cash: new CashRegistersService(db, audit),
        expenses: new ExpensesService(db, audit),
        reports: new ReportsService(db),
      },
      authenticate,
    ),
  );
  app.use(API_PREFIX, createSyncRouter(new SyncService(db), authenticate));
  app.use(API_PREFIX, createOcrRouter(ocr ?? new TesseractEngine(), authenticate));
  app.use(API_PREFIX, createBranchesRouter(new BranchesService(db, audit), authenticate));
  app.use(API_PREFIX, createTransfersRouter(new TransfersService(db, audit), authenticate));
}
