import { Router, type Request, type RequestHandler } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { requirePermissions } from '../../common/middleware/authorization.js';
import type { SyncService } from './sync.service.js';
import { pullQuery, pushBody, recordsQuery } from './sync.schemas.js';
import { z } from 'zod';

function actorOf(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

const dismissBody = z.object({ reason: z.string().trim().min(3).max(200) });

/** Offline sync endpoints. Each entry is checked against its own permission (billing:create or inventory:adjust). */
export function createSyncRouter(service: SyncService, authenticate: RequestHandler): Router {
  const router = Router();
  router.use('/sync', authenticate);

  /**
   * @openapi
   * /api/v1/sync/push:
   *   post:
   *     summary: Send queued sales and stock changes from a till. Safe to repeat.
   *     tags: [Sync]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Per-entry outcome (SYNCED, PENDING, FAILED or REQUIRES_REVIEW) }
   */
  router.post('/sync/push', async (req, res) => {
    const body = pushBody.parse(req.body);
    const results = await service.push(actorOf(req), body.deviceId, body.entries);
    res.json({ results });
  });

  /**
   * @openapi
   * /api/v1/sync/products:
   *   get:
   *     summary: Products changed since a cursor, for the till's local catalogue
   *     tags: [Sync]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Page of products with nextCursor and hasMore }
   */
  router.get('/sync/products', requirePermissions('product:read'), async (req, res) => {
    const q = pullQuery.parse(req.query);
    res.json(await service.pullProducts(actorOf(req), q.cursor, q.limit));
  });

  /**
   * @openapi
   * /api/v1/sync/customers:
   *   get:
   *     summary: Customers changed since a cursor, with outstanding balance
   *     tags: [Sync]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Page of customers with nextCursor and hasMore }
   */
  router.get('/sync/customers', requirePermissions('billing:create'), async (req, res) => {
    const q = pullQuery.parse(req.query);
    res.json(await service.pullCustomers(actorOf(req), q.cursor, q.limit));
  });

  /**
   * @openapi
   * /api/v1/sync/records:
   *   get:
   *     summary: Sync records, filtered by status (owners and managers)
   *     tags: [Sync]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Paged sync records }
   */
  router.get('/sync/records', requirePermissions('sync:manage'), async (req, res) => {
    res.json(await service.listRecords(actorOf(req), recordsQuery.parse(req.query)));
  });

  /**
   * @openapi
   * /api/v1/sync/records/{id}/retry:
   *   post:
   *     summary: Re-apply a record that needed review, after the cause is fixed
   *     tags: [Sync]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: New outcome }
   *       409: { description: Record is not awaiting review }
   */
  router.post('/sync/records/:id/retry', requirePermissions('sync:manage'), async (req, res) => {
    res.json({ result: await service.retry(actorOf(req), String(req.params['id'] ?? '')) });
  });

  /**
   * @openapi
   * /api/v1/sync/records/{id}/dismiss:
   *   post:
   *     summary: Stop a record that needed review from ever being applied
   *     tags: [Sync]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Record marked FAILED }
   */
  router.post('/sync/records/:id/dismiss', requirePermissions('sync:manage'), async (req, res) => {
    const record = await service.dismiss(actorOf(req), String(req.params['id'] ?? ''), dismissBody.parse(req.body).reason);
    res.json({ record });
  });

  return router;
}
