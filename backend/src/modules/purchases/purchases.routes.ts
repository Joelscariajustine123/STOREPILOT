import { Router, type Request, type RequestHandler } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { requirePermissions } from '../../common/middleware/authorization.js';
import type { PurchasesService } from './purchases.service.js';
import { listPurchasesQuery, purchaseCreateSchema } from './purchases.schemas.js';

function actorOf(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

/** Purchase invoices. All endpoints need purchase:write. */
export function createPurchasesRouter(service: PurchasesService, authenticate: RequestHandler): Router {
  const router = Router();
  router.use('/purchases', authenticate);

  /**
   * @openapi
   * /api/v1/purchases:
   *   get:
   *     summary: List purchases (branch-scoped for branch accounts)
   *     tags: [Purchases]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Paged purchases }
   */
  router.get('/purchases', requirePermissions('purchase:write'), async (req, res) => {
    res.json(await service.list(actorOf(req), listPurchasesQuery.parse(req.query)));
  });

  /**
   * @openapi
   * /api/v1/purchases:
   *   post:
   *     summary: Record a supplier invoice as an order (ORDERED, no stock yet)
   *     tags: [Purchases]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       201: { description: Purchase created }
   *       409: { description: Duplicate invoice number for this supplier }
   */
  router.post('/purchases', requirePermissions('purchase:write'), async (req, res) => {
    const purchase = await service.create(actorOf(req), purchaseCreateSchema.parse(req.body), req.ip);
    res.status(201).json({ purchase });
  });

  /**
   * @openapi
   * /api/v1/purchases/{id}:
   *   get:
   *     summary: One purchase with its lines
   *     tags: [Purchases]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Purchase }
   *       404: { description: Not found or outside your branch }
   */
  router.get('/purchases/:id', requirePermissions('purchase:write'), async (req, res) => {
    res.json({ purchase: await service.get(actorOf(req), String(req.params['id'] ?? '')) });
  });

  /**
   * @openapi
   * /api/v1/purchases/{id}/receive:
   *   post:
   *     summary: Receive goods. Posts stock and makes the invoice payable.
   *     tags: [Purchases]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Received purchase }
   *       409: { description: Not in ORDERED state }
   */
  router.post('/purchases/:id/receive', requirePermissions('purchase:write'), async (req, res) => {
    res.json({ purchase: await service.receive(actorOf(req), String(req.params['id'] ?? ''), req.ip) });
  });

  /**
   * @openapi
   * /api/v1/purchases/{id}/cancel:
   *   post:
   *     summary: Cancel an order that has not been received
   *     tags: [Purchases]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Cancelled }
   *       409: { description: Already received or cancelled }
   */
  router.post('/purchases/:id/cancel', requirePermissions('purchase:write'), async (req, res) => {
    res.json({ purchase: await service.cancel(actorOf(req), String(req.params['id'] ?? ''), req.ip) });
  });

  return router;
}
