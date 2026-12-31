import type { RequestHandler } from 'express';
import type { Database } from '../../database/prisma.js';
import { AppError } from '../errors/app-error.js';
import { loadPrincipal } from '../../modules/auth/principal.js';
import type { AccessTokenService } from '../../modules/auth/access-token.js';

/**
 * Verifies the Bearer access token and loads the caller's current role and permissions.
 * Deactivated users are rejected even if their token has not expired yet.
 */
export function authenticate(db: Database, tokens: AccessTokenService): RequestHandler {
  return async (req, _res, next) => {
    try {
      const match = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '');
      if (!match?.[1]) throw AppError.unauthorized();

      const { userId } = await tokens.verify(match[1]);
      const principal = await loadPrincipal(db, userId);
      if (!principal) throw AppError.unauthorized('Session is no longer valid');

      req.auth = principal;
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Requires every listed permission. Must follow `authenticate`. */
export function requirePermissions(...required: string[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) return next(AppError.unauthorized());
    const granted = required.every((permission) => req.auth?.permissions.has(permission));
    if (!granted) return next(AppError.forbidden());
    next();
  };
}
