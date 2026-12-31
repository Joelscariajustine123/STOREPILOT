import { describe, expect, it } from 'vitest';
import { equaliseVerificationTime, hashPassword, verifyPassword } from '../../src/common/security/password.js';
import { generateRefreshToken, hashToken } from '../../src/common/security/refresh-token.js';
import { passwordSchema } from '../../src/modules/auth/auth.schemas.js';

describe('password hashing', () => {
  it('verifies the correct password and rejects others', async () => {
    const hash = await hashPassword('Correct-horse-1');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    await expect(verifyPassword(hash, 'Correct-horse-1')).resolves.toBe(true);
    await expect(verifyPassword(hash, 'Wrong-horse-1')).resolves.toBe(false);
  });

  it('treats a malformed stored hash as a failed verification', async () => {
    await expect(verifyPassword('not-a-hash', 'anything')).resolves.toBe(false);
  });

  it('timing equalisation resolves without throwing', async () => {
    await expect(equaliseVerificationTime('whatever')).resolves.toBeUndefined();
  });
});

describe('password policy', () => {
  it.each(['short1', 'alllettersonly', '1234567890123'])('rejects weak password %s', (value) => {
    expect(passwordSchema.safeParse(value).success).toBe(false);
  });

  it('accepts a password with letters and digits of sufficient length', () => {
    expect(passwordSchema.safeParse('Sunshine2026!').success).toBe(true);
  });
});

describe('refresh tokens', () => {
  it('generates unique high-entropy opaque tokens', () => {
    const a = generateRefreshToken();
    const b = generateRefreshToken();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(60);
  });

  it('hashes deterministically without exposing the raw token', () => {
    const token = generateRefreshToken();
    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).not.toContain(token);
    expect(hashToken(token)).toHaveLength(64);
  });
});
