import type { AuthPrincipal } from '../modules/auth/auth.types.js';
import type { PlatformPrincipal } from '../modules/platform/platform.types.js';

declare module 'express-serve-static-core' {
  interface Request {
    /** Set by the authenticate middleware for protected routes. */
    auth?: AuthPrincipal;
    /** Set by the platform-admin middleware. Tenant data is never reachable with this. */
    platformAdmin?: PlatformPrincipal;
  }
}

export {};
