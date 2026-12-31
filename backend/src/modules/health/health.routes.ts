import { Router } from 'express';
import type { HealthController } from './health.controller.js';

export function createHealthRouter(controller: HealthController): Router {
  const router = Router();

  /**
   * @openapi
   * /api/v1/health:
   *   get:
   *     summary: Application and dependency health
   *     tags: [Health]
   *     responses:
   *       200:
   *         description: Service is healthy
   *       503:
   *         description: At least one dependency is down
   */
  router.get('/health', controller.get);
  return router;
}
