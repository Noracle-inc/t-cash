import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const TOKEN_BYTES = 32;
const HASH_BYTES = 64;
export function createSessionToken() { return randomBytes(TOKEN_BYTES).toString('base64url'); }
export function hashSessionToken(token) { return createHash('sha256').update(token).digest(); }
export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 1024) throw new Error('Password must be between 12 and 1024 characters.');
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, HASH_BYTES, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$16384$8$1$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}
export async function verifyPassword(password, encoded) {
  const [algorithm, n, r, p, saltText, hashText, ...extra] = String(encoded).split('$');
  if (algorithm !== 'scrypt' || n !== '16384' || r !== '8' || p !== '1' || !saltText || !hashText || extra.length) return false;
  try {
    const expected = Buffer.from(hashText, 'base64url');
    if (expected.length !== HASH_BYTES) return false;
    const actual = await scrypt(String(password), Buffer.from(saltText, 'base64url'), HASH_BYTES, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    return timingSafeEqual(actual, expected);
  } catch { return false; }
}
export function safeEqual(a, b) {
  const left = Buffer.from(String(a)); const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}
