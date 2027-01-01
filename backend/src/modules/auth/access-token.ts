import { SignJWT, jwtVerify } from 'jose';
import { randomUUID } from 'node:crypto';
import { AppError } from '../../common/errors/app-error.js';

const ISSUER = 'storepilot-api';
const AUDIENCE = 'storepilot-app';

/**
 * Short-lived HS256 access tokens. The token only identifies the user;
 * roles and permissions are resolved from the database on each request.
 */
export class AccessTokenService {
  private readonly key: Uint8Array;

  constructor(
    secret: string,
    private readonly ttl: string,
    private readonly ttlSeconds: number,
    private readonly audience: string = AUDIENCE,
  ) {
    this.key = new TextEncoder().encode(secret);
  }

  get expiresIn(): number {
    return this.ttlSeconds;
  }

  async issue(userId: string): Promise<string> {
    return new SignJWT({})
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(userId)
      .setIssuer(ISSUER)
      .setAudience(this.audience)
      .setIssuedAt()
      .setExpirationTime(this.ttl)
      .setJti(randomUUID())
      .sign(this.key);
  }

  async verify(token: string): Promise<{ userId: string }> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: ISSUER,
        audience: this.audience,
        algorithms: ['HS256'],
      });
      if (!payload.sub) throw new Error('missing subject');
      return { userId: payload.sub };
    } catch {
      throw AppError.unauthorized('Invalid or expired access token');
    }
  }
}
