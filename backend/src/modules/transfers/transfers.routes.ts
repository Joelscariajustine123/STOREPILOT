import { Router, type Request, type RequestHandler } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { requirePermissions } from '../../common/middleware/authorization.js';
import type { TransfersService } from './transfers.service.js';
import { listTransfersQuery, transferCreateSchema } from './transfers.schemas.js';

function actorOf(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

/** Stock transfers between branches. Both endpoints need inventory:adjust. */
export function createTransfersRouter(service: TransfersService, authenticate: RequestHandler): Router {
  const router = Router();
  router.use('/stock-transfers', authenticate);

  /**
   * @openapi
   * /api/v1/stock-transfers:
   *   post:
   *     summary: Send stock from one branch to another (both legs in one step)
   *     tags: [Transfers]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       201: { description: Transfer posted }
   *       200: { description: Same clientUuid seen before; original returned, nothing moved }
   *       409: { description: Not enough stock, or a branch is closed }
   */
  router.post('/stock-transfers', requirePermissions('inventory:adjust'), async (req, res) => {
    const { transfer, created } = await service.create(actorOf(req), transferCreateSchema.parse(req.body));
    res.status(created ? 201 : 200).json({ transfer });
  });

  router.get('/stock-transfers', requirePermissions('inventory:adjust'), async (req, res) => {
    res.json(await service.list(actorOf(req), listTransfersQuery.parse(req.query)));
  });

  return router;
}
