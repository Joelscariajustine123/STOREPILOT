import { Router, type Request, type RequestHandler } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { requirePermissions } from '../../common/middleware/authorization.js';
import type { InventoryService } from './inventory.service.js';
import { adjustmentSchema, expiringQuery, movementsQuery, reorderLevelSchema, stockQuery } from './inventory.schemas.js';

function actorOf(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

/** Stock endpoints. Reads need inventory:read; any change needs inventory:adjust. */
export function createInventoryRouter(service: InventoryService, authenticate: RequestHandler): Router {
  const router = Router();
  router.use('/inventory', authenticate);

  /**
   * @openapi
   * /api/v1/inventory/stock:
   *   get:
   *     summary: Stock on hand for a branch (set lowStockOnly=true for items at or below reorder level)
   *     tags: [Inventory]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Paged stock rows }
   *       400: { description: branchId required for unrestricted accounts }
   */
  router.get('/inventory/stock', requirePermissions('inventory:read'), async (req, res) => {
    res.json(await service.listStock(actorOf(req), stockQuery.parse(req.query)));
  });

  /**
   * @openapi
   * /api/v1/inventory/adjustments:
   *   post:
   *     summary: Record opening stock, a stock-count adjustment or damage
   *     description: Quantities are signed decimal strings. Stock cannot go negative. Batch-tracked products require batchNumber.
   *     tags: [Inventory]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       201: { description: Movement recorded }
   *       400: { description: Invalid input for the adjustment type }
   *       409: { description: INSUFFICIENT_STOCK or INSUFFICIENT_BATCH_STOCK }
   */
  router.post('/inventory/adjustments', requirePermissions('inventory:adjust'), async (req, res) => {
    const result = await service.adjust(actorOf(req), adjustmentSchema.parse(req.body), req.ip);
    res.status(201).json({ movement: result });
  });

  /**
   * @openapi
   * /api/v1/inventory/reorder-level:
   *   put:
   *     summary: Set the reorder level for a product in a branch
   *     tags: [Inventory]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Reorder level saved }
   */
  router.put('/inventory/reorder-level', requirePermissions('inventory:adjust'), async (req, res) => {
    res.json(await service.setReorderLevel(actorOf(req), reorderLevelSchema.parse(req.body), req.ip));
  });

  /**
   * @openapi
   * /api/v1/inventory/movements:
   *   get:
   *     summary: Stock movement ledger, newest first
   *     tags: [Inventory]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Paged movements }
   */
  router.get('/inventory/movements', requirePermissions('inventory:read'), async (req, res) => {
    res.json(await service.listMovements(actorOf(req), movementsQuery.parse(req.query)));
  });

  /**
   * @openapi
   * /api/v1/inventory/batches/expiring:
   *   get:
   *     summary: Batches with stock whose expiry is within N days (default 30)
   *     tags: [Inventory]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Batches ordered by expiry }
   */
  router.get('/inventory/batches/expiring', requirePermissions('inventory:read'), async (req, res) => {
    res.json(await service.listExpiringBatches(actorOf(req), expiringQuery.parse(req.query)));
  });

  return router;
}
