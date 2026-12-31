import { Router, type Request, type RequestHandler } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { requirePermissions } from '../../common/middleware/authorization.js';
import type { CustomersService } from './customers.service.js';
import { collectionSchema, customerCreateSchema, customerUpdateSchema, ledgerQuery, listCustomersQuery } from './customers.schemas.js';

function actorOf(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

/** Customer endpoints. All need customer:write (no separate read permission yet). */
export function createCustomersRouter(service: CustomersService, authenticate: RequestHandler): Router {
  const router = Router();
  router.use('/customers', authenticate);

  /**
   * @openapi
   * /api/v1/customers:
   *   get:
   *     summary: List customers with outstanding balance
   *     tags: [Customers]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Paged customers }
   */
  router.get('/customers', requirePermissions('customer:write'), async (req, res) => {
    res.json(await service.list(actorOf(req), listCustomersQuery.parse(req.query)));
  });

  /**
   * @openapi
   * /api/v1/customers:
   *   post:
   *     summary: Create a customer with an optional credit limit
   *     tags: [Customers]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       201: { description: Customer created }
   *       409: { description: Phone already used }
   */
  router.post('/customers', requirePermissions('customer:write'), async (req, res) => {
    const customer = await service.create(actorOf(req), customerCreateSchema.parse(req.body), req.ip);
    res.status(201).json({ customer });
  });

  /**
   * @openapi
   * /api/v1/customers/{id}:
   *   get:
   *     summary: One customer with outstanding balance
   *     tags: [Customers]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Customer }
   */
  router.get('/customers/:id', requirePermissions('customer:write'), async (req, res) => {
    res.json({ customer: await service.get(actorOf(req), String(req.params['id'] ?? '')) });
  });

  /**
   * @openapi
   * /api/v1/customers/{id}:
   *   patch:
   *     summary: Update customer details, credit limit or activation
   *     tags: [Customers]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Updated customer }
   */
  router.patch('/customers/:id', requirePermissions('customer:write'), async (req, res) => {
    const customer = await service.update(
      actorOf(req),
      String(req.params['id'] ?? ''),
      customerUpdateSchema.parse(req.body),
      req.ip,
    );
    res.json({ customer });
  });

  /**
   * @openapi
   * /api/v1/customers/{id}/collections:
   *   post:
   *     summary: Record money received against the outstanding balance
   *     tags: [Customers]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       201: { description: Collection recorded }
   *       409: { description: PAYMENT_EXCEEDS_DUE }
   */
  router.post('/customers/:id/collections', requirePermissions('customer:write'), async (req, res) => {
    const collection = await service.collect(
      actorOf(req),
      String(req.params['id'] ?? ''),
      collectionSchema.parse(req.body),
      req.ip,
    );
    res.status(201).json({ collection });
  });

  /**
   * @openapi
   * /api/v1/customers/{id}/ledger:
   *   get:
   *     summary: Credit ledger, newest first
   *     tags: [Customers]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Paged ledger entries }
   */
  router.get('/customers/:id/ledger', requirePermissions('customer:write'), async (req, res) => {
    res.json(await service.ledger(actorOf(req), String(req.params['id'] ?? ''), ledgerQuery.parse(req.query)));
  });

  return router;
}
