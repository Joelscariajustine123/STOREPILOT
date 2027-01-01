import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

/**
 * scrypt parameters (memory-hard, OWASP-recommended class). Built into Node, so there is
 * no native module to compile or load on the hosting server.
 */
const N = 32768;
const R = 8;
const P = 1;
const KEY_LENGTH = 64;
const SALT_BYTES = 16;
const MAX_MEMORY = 64 * 1024 * 1024;

export async function hashPassword(plain: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await scrypt(plain, salt, KEY_LENGTH, { N, r: R, p: P, maxmem: MAX_MEMORY });
  return `$scrypt$N=${N},r=${R},p=${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  // Expected shape: $scrypt$N=<n>,r=<r>,p=<p>$<salt base64>$<key base64>
  const parts = hash.split('$');
  if (parts.length !== 5 || parts[0] !== '' || parts[1] !== 'scrypt') {
    return false; // malformed hash is treated as a failed verification
  }
  const params = new Map(parts[2]!.split(',').map((kv) => kv.split('=') as [string, string]));
  const n = Number(params.get('N'));
  const r = Number(params.get('r'));
  const p = Number(params.get('p'));
  if (![n, r, p].every((v) => Number.isInteger(v) && v > 0)) return false;

  const salt = Buffer.from(parts[3]!, 'base64');
  const expected = Buffer.from(parts[4]!, 'base64');
  if (expected.length === 0) return false;
  try {
    const actual = await scrypt(plain, salt, expected.length, { N: n, r, p, maxmem: MAX_MEMORY });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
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
