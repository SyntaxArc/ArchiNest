import { pbkdf2, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const PBKDF2_SCHEME = 'pbkdf2_sha256';
const SCRYPT_SCHEME = 'scrypt';
const SEPARATOR = '$';
const DIGEST_BYTES = 32;
const LEGACY_ITERATIONS = 100_000;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

const pbkdf2Async = promisify(pbkdf2);
const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

export interface Pbkdf2Settings {
  iterations: number;
  saltLength: number;
}

function decode(text: string | undefined): Buffer {
  return text !== undefined && BASE64.test(text) ? Buffer.from(text, 'base64') : Buffer.alloc(0);
}

function positive(text: string | undefined): number {
  const value = Number(text);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function isSame(actual: Buffer, expected: Buffer): boolean {
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function matchesPbkdf2(password: string, salt: Buffer, expected: Buffer, iterations: number): Promise<boolean> {
  if (iterations === 0 || expected.length !== DIGEST_BYTES) return false;
  return isSame(await pbkdf2Async(password, salt, iterations, DIGEST_BYTES, 'sha256'), expected);
}

async function matchesScrypt(password: string, parts: readonly string[]): Promise<boolean> {
  const [cost, block, parallel] = parts.slice(1, 4).map(positive) as [number, number, number];
  const expected = decode(parts[5]);
  if (parts.length !== 6 || cost * block * parallel === 0 || expected.length === 0) return false;
  try {
    const options = { N: cost, r: block, p: parallel, maxmem: 256 * cost * block };
    return isSame(await scryptAsync(password, decode(parts[4]), expected.length, options), expected);
  } catch {
    return false;
  }
}

export async function hashPbkdf2(password: string, { iterations, saltLength }: Pbkdf2Settings): Promise<string> {
  const salt = randomBytes(saltLength);
  const derived = await pbkdf2Async(password, salt, iterations, DIGEST_BYTES, 'sha256');
  return [PBKDF2_SCHEME, iterations, salt.toString('base64'), derived.toString('base64')].join(SEPARATOR);
}

export async function verifyHash(password: string, stored: string, { iterations, saltLength }: Pbkdf2Settings): Promise<boolean> {
  const parts = stored.split(SEPARATOR);
  if (parts[0] === PBKDF2_SCHEME) {
    return parts.length === 4 && matchesPbkdf2(password, decode(parts[2]), decode(parts[3]), positive(parts[1]));
  }
  if (parts[0] === SCRYPT_SCHEME) return matchesScrypt(password, parts);
  const legacy = decode(stored);
  const [salt, expected] = [legacy.subarray(0, saltLength), legacy.subarray(saltLength)];
  for (const count of new Set([iterations, LEGACY_ITERATIONS])) {
    if (await matchesPbkdf2(password, salt, expected, count)) return true;
  }
  return false;
}
