import argon2 from 'argon2';

/** Argon2id parameters (OWASP-recommended minimum class). */
const HASH_OPTIONS: argon2.Options = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };

export function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, HASH_OPTIONS);
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false; // malformed hash is treated as a failed verification
  }
}

let dummyHash: Promise<string> | undefined;

/**
 * Spend the same time as a real verification when the account does not exist,
 * so response timing does not reveal which e-mail addresses are registered.
 */
export async function equaliseVerificationTime(plain: string): Promise<void> {
  dummyHash ??= hashPassword('storepilot-timing-placeholder');
  await verifyPassword(await dummyHash, plain);
}
