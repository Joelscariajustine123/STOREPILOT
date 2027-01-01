import type { RequestHandler } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import type { AccessTokenService } from '../auth/access-token.js';
import type { PlatformService } from './platform.service.js';

/** Verifies a platform-admin token (separate audience) and loads the operator. */
export function authenticatePlatform(service: PlatformService, tokens: AccessTokenService): RequestHandler {
  return async (req, _res, next) => {
    try {
      const match = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '');
      if (!match?.[1]) throw AppError.unauthorized();
      const { userId } = await tokens.verify(match[1]);
      const principal = await service.principalFor(userId);
      if (!principal) throw AppError.unauthorized('Session is no longer valid');
      req.platformAdmin = principal;
      next();
    } catch (err) {
      next(err);
    }
  };
}
