import { createHash, randomBytes } from 'node:crypto';

/** Opaque refresh token: 384 bits of randomness. Only its hash is stored. */
export function generateRefreshToken(): string {
  return randomBytes(48).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
