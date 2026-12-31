import { Router, type Request, type RequestHandler } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { requirePermissions } from '../../common/middleware/authorization.js';
import type { SuppliersService } from './suppliers.service.js';
import { listSuppliersQuery, supplierCreateSchema, supplierPaymentSchema, supplierUpdateSchema } from './suppliers.schemas.js';

function actorOf(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

/** Supplier endpoints. Reads and writes both need supplier:write (no separate read permission yet). */
export function createSuppliersRouter(service: SuppliersService, authenticate: RequestHandler): Router {
  const router = Router();
  router.use('/suppliers', authenticate);

  /**
   * @openapi
   * /api/v1/suppliers:
   *   get:
   *     summary: List suppliers with the amount payable to each
   *     tags: [Suppliers]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Paged suppliers }
   */
  router.get('/suppliers', requirePermissions('supplier:write'), async (req, res) => {
    res.json(await service.list(actorOf(req), listSuppliersQuery.parse(req.query)));
  });

  /**
   * @openapi
   * /api/v1/suppliers:
   *   post:
   *     summary: Create a supplier
   *     tags: [Suppliers]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       201: { description: Supplier created }
   */
  router.post('/suppliers', requirePermissions('supplier:write'), async (req, res) => {
    const supplier = await service.create(actorOf(req), supplierCreateSchema.parse(req.body), req.ip);
    res.status(201).json({ supplier });
  });

  /**
   * @openapi
   * /api/v1/suppliers/{id}:
   *   get:
   *     summary: One supplier with its payable balance
   *     tags: [Suppliers]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Supplier }
   *       404: { description: Not found }
   */
  router.get('/suppliers/:id', requirePermissions('supplier:write'), async (req, res) => {
    res.json({ supplier: await service.get(actorOf(req), String(req.params['id'] ?? '')) });
  });

  /**
   * @openapi
   * /api/v1/suppliers/{id}:
   *   patch:
   *     summary: Update a supplier's details or activation
   *     tags: [Suppliers]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Updated supplier }
   */
  router.patch('/suppliers/:id', requirePermissions('supplier:write'), async (req, res) => {
    const supplier = await service.update(
      actorOf(req),
      String(req.params['id'] ?? ''),
      supplierUpdateSchema.parse(req.body),
      req.ip,
    );
    res.json({ supplier });
  });

  /**
   * @openapi
   * /api/v1/suppliers/{id}/payments:
   *   post:
   *     summary: Pay a supplier, against one received invoice (purchaseId) or on account
   *     tags: [Suppliers]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       201: { description: Payment recorded }
   *       409: { description: PAYMENT_EXCEEDS_DUE or invoice not yet received }
   */
  router.post('/suppliers/:id/payments', requirePermissions('supplier:write'), async (req, res) => {
    const payment = await service.pay(
      actorOf(req),
      String(req.params['id'] ?? ''),
      supplierPaymentSchema.parse(req.body),
      req.ip,
    );
    res.status(201).json({ payment });
  });

  return router;
}
