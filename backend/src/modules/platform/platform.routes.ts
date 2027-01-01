import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { PlatformService } from './platform.service.js';
import { platformLoginSchema, createBusinessSchema, businessIdParamSchema, businessStatusSchema } from './platform.schemas.js';
import { AppError } from '../../common/errors/app-error.js';

/**
 * Platform routes, mounted under /api/v1/admin. Tokens here use a separate audience,
 * so a tenant token cannot reach them and an admin token cannot reach tenant data.
 */
export function createPlatformRouter(deps: {
  service: PlatformService;
  authenticate: RequestHandler;
  loginRateLimitMax: number;
}): Router {
  const { service, authenticate, loginRateLimitMax } = deps;
  const router = Router();

  // Brute-force protection for operator sign-in: per client IP, 15-minute window.
  const operatorLoginLimiter: RequestHandler = rateLimit({
    windowMs: 15 * 60_000,
    limit: loginRateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts, please try again later' } },
  });

  /**
   * @openapi
   * /api/v1/admin/auth/login:
   *   post:
   *     summary: Platform operator sign-in
   *     tags: [Platform]
   *     responses:
   *       200: { description: Access token for the platform API }
   *       401: { description: Invalid e-mail or password }
   *       423: { description: Account temporarily locked }
   */
  router.post('/admin/auth/login', operatorLoginLimiter, async (req, res) => {
    const input = platformLoginSchema.parse(req.body);
    res.json(await service.login(input));
  });

  router.get('/admin/businesses', authenticate, async (_req, res) => {
    res.json({ items: await service.listBusinesses() });
  });

  router.post('/admin/businesses', authenticate, async (req, res) => {
    const input = createBusinessSchema.parse(req.body);
    const business = await service.createBusiness(input, req.platformAdmin!.adminId);
    res.status(201).json(business);
  });

  router.get('/admin/businesses/:id', authenticate, async (req, res) => {
    const id = businessIdParamSchema.parse(req.params.id);
    res.json(await service.getBusiness(id));
  });

  router.patch('/admin/businesses/:id/status', authenticate, async (req, res) => {
    const id = businessIdParamSchema.parse(req.params.id);
    const { status } = businessStatusSchema.parse(req.body);
    if (!req.platformAdmin) throw AppError.unauthorized();
    res.json(await service.setBusinessStatus(id, status, req.platformAdmin.adminId));
  });

  return router;
}
