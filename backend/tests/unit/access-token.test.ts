import { describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import { AccessTokenService } from '../../src/modules/auth/access-token.js';

const SECRET = 'unit-test-secret-that-is-long-enough-1234';
const service = new AccessTokenService(SECRET, '15m', 900);

describe('AccessTokenService', () => {
  it('issues tokens that verify and carry the subject', async () => {
    const token = await service.issue('11111111-1111-4111-8111-111111111111');
    await expect(service.verify(token)).resolves.toEqual({ userId: '11111111-1111-4111-8111-111111111111' });
    expect(service.expiresIn).toBe(900);
  });

  it('rejects a token signed with a different secret', async () => {
    const other = new AccessTokenService('another-secret-that-is-also-long-enough-99', '15m', 900);
    const token = await other.issue('user-1');
    await expect(service.verify(token)).rejects.toMatchObject({ statusCode: 401 });
  });

  it('rejects a tampered token', async () => {
    const token = await service.issue('user-1');
    const [h, p, s] = token.split('.');
    const forgedPayload = Buffer.from(JSON.stringify({ sub: 'someone-else', iss: 'storepilot-api', aud: 'storepilot-app' })).toString('base64url');
    await expect(service.verify(`${h}.${forgedPayload}.${s}`)).rejects.toMatchObject({ statusCode: 401 });
  });

  it('rejects an expired token', async () => {
    const key = new TextEncoder().encode(SECRET);
    const expired = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-1')
      .setIssuer('storepilot-api')
      .setAudience('storepilot-app')
      .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(key);
    await expect(service.verify(expired)).rejects.toMatchObject({ statusCode: 401 });
  });

  it('rejects a token with the wrong audience', async () => {
    const key = new TextEncoder().encode(SECRET);
    const wrongAudience = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-1')
      .setIssuer('storepilot-api')
      .setAudience('some-other-app')
      .setExpirationTime('5m')
      .sign(key);
    await expect(service.verify(wrongAudience)).rejects.toMatchObject({ statusCode: 401 });
  });
});
