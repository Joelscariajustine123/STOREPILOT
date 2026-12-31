import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { AuthController } from './auth.controller.js';

export interface AuthRouteOptions {
  controller: AuthController;
  authenticate: RequestHandler;
  loginRateLimitMax: number;
}

export function createAuthRouter({ controller, authenticate, loginRateLimitMax }: AuthRouteOptions): Router {
  const router = Router();

  // Brute-force protection on credential endpoints: per client IP, 15-minute window.
  const credentialLimiter: RequestHandler = rateLimit({
    windowMs: 15 * 60_000,
    limit: loginRateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts, please try again later' } },
  });

  /**
   * @openapi
   * /api/v1/auth/login:
   *   post:
   *     summary: Sign in with business code, e-mail and password
   *     tags: [Auth]
   *     responses:
   *       200: { description: Access and refresh tokens with the user profile }
   *       401: { description: Invalid credentials }
   *       403: { description: Account deactivated }
   *       423: { description: Account temporarily locked after repeated failures }
   */
  router.post('/auth/login', credentialLimiter, controller.login);

  /**
   * @openapi
   * /api/v1/auth/refresh:
   *   post:
   *     summary: Rotate a refresh token and obtain a new session
   *     tags: [Auth]
   *     responses:
   *       200: { description: New token pair }
   *       401: { description: Invalid, expired or reused refresh token }
   */
  router.post('/auth/refresh', credentialLimiter, controller.refresh);

  /**
   * @openapi
   * /api/v1/auth/logout:
   *   post:
   *     summary: Revoke the session of a refresh token
   *     tags: [Auth]
   *     responses:
   *       204: { description: Signed out }
   */
  router.post('/auth/logout', controller.logout);

  /**
   * @openapi
   * /api/v1/auth/me:
   *   get:
   *     summary: Current user profile and permissions
   *     tags: [Auth]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: User profile }
   *       401: { description: Missing or invalid access token }
   */
  router.get('/auth/me', authenticate, controller.me);

  /**
   * @openapi
   * /api/v1/auth/change-password:
   *   post:
   *     summary: Change password and sign out all other sessions
   *     tags: [Auth]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: New token pair for this device }
   *       400: { description: Current password incorrect or new password fails policy }
   */
  router.post('/auth/change-password', authenticate, controller.changePassword);

  return router;
}
