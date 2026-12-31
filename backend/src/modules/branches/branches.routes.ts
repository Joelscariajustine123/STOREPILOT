import { Router, type Request, type RequestHandler } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { requirePermissions } from '../../common/middleware/authorization.js';
import type { BranchesService } from './branches.service.js';
import { branchCreateSchema, branchUpdateSchema } from './branches.schemas.js';

function actorOf(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

/** Branches. Reads need a signed-in account; writes need branch:manage. */
export function createBranchesRouter(service: BranchesService, authenticate: RequestHandler): Router {
  const router = Router();
  router.use('/branches', authenticate);

  /**
   * @openapi
   * /api/v1/branches:
   *   get:
   *     summary: List branches (a branch account sees only its own)
   *     tags: [Branches]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Branches }
   */
  router.get('/branches', async (req, res) => {
    res.json({ items: await service.list(actorOf(req)) });
  });

  router.get('/branches/:id', async (req, res) => {
    res.json({ branch: await service.get(actorOf(req), String(req.params['id'] ?? '')) });
  });

  /**
   * @openapi
   * /api/v1/branches:
   *   post:
   *     summary: Open a branch
   *     tags: [Branches]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       201: { description: Branch created }
   *       409: { description: Code already used }
   */
  router.post('/branches', requirePermissions('branch:manage'), async (req, res) => {
    res.status(201).json({ branch: await service.create(actorOf(req), branchCreateSchema.parse(req.body)) });
  });

  router.patch('/branches/:id', requirePermissions('branch:manage'), async (req, res) => {
    res.json({
      branch: await service.update(actorOf(req), String(req.params['id'] ?? ''), branchUpdateSchema.parse(req.body)),
    });
  });

  return router;
}
