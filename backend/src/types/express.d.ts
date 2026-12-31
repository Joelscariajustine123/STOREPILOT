import type { AuthPrincipal } from '../modules/auth/auth.types.js';

declare module 'express-serve-static-core' {
  interface Request {
    /** Set by the authenticate middleware for protected routes. */
    auth?: AuthPrincipal;
  }
}

export {};
