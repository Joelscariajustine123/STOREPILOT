import { Router, type RequestHandler } from 'express';
import type { UsersController } from './users.controller.js';
import { requirePermissions } from '../../common/middleware/authorization.js';

export function createUsersRouter(controller: UsersController, authenticate: RequestHandler): Router {
  const router = Router();
  router.use('/users', authenticate);
  router.use('/roles', authenticate);

  /**
   * @openapi
   * /api/v1/users:
   *   get:
   *     summary: List users in the caller's business
   *     tags: [Users]
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - { in: query, name: page, schema: { type: integer, minimum: 1 } }
   *       - { in: query, name: pageSize, schema: { type: integer, minimum: 1, maximum: 100 } }
   *       - { in: query, name: q, schema: { type: string } }
   *     responses:
   *       200: { description: Paged list of users }
   *       403: { description: Missing user:manage permission }
   */
  router.get('/users', requirePermissions('user:manage'), controller.list);

  /**
   * @openapi
   * /api/v1/users:
   *   post:
   *     summary: Create a user
   *     tags: [Users]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       201: { description: User created }
   *       400: { description: Validation error or unknown role }
   *       403: { description: Not permitted to create this user or role }
   *       409: { description: E-mail already in use }
   */
  router.post('/users', requirePermissions('user:manage'), controller.create);

  /**
   * @openapi
   * /api/v1/users/{id}:
   *   patch:
   *     summary: Update a user (name, role, branch, activation, unlock)
   *     tags: [Users]
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200: { description: Updated user }
   *       403: { description: Not permitted }
   *       404: { description: User not found in this business }
   */
  router.patch('/users/:id', requirePermissions('user:manage'), controller.update);

  /**
   * @openapi
   * /api/v1/roles:
   *   get:
   *     summary: Roles available to the caller with their permissions
   *     tags: [Users]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Role list }
   */
  router.get('/roles', requirePermissions('user:manage'), controller.roles);

  return router;
}
