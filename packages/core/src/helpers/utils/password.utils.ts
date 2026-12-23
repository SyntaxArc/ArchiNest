import { randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { InvalidPasswordError } from '../../models/errors/validation.errors.js';
import type { AuthConfigSection } from '../../configs/sections/auth.section.js';

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

const KEY_LENGTH = 64;
const BLOCK_SIZE = 8;
const PARALLELISM = 1;
const LOWERCASE = 'abcdefghijklmnopqrstuvwxyz';
const UPPERCASE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DIGITS = '0123456789';
const SPECIAL = '!@#$%^&*()-_=+[]{}<>?';

function maxMemory(cost: number): number {
  return 256 * cost * BLOCK_SIZE;
}

export class PasswordUtils {
  constructor(private readonly config: AuthConfigSection) {}

  async hashPassword(password: string): Promise<string> {
    const cost = this.config.PASSWORD_HASH_COST;
    const salt = randomBytes(16);
    const derived = await scryptAsync(password, salt, KEY_LENGTH, {
      N: cost,
      r: BLOCK_SIZE,
      p: PARALLELISM,
      maxmem: maxMemory(cost),
    });
    return ['scrypt', cost, BLOCK_SIZE, PARALLELISM, salt.toString('base64'), derived.toString('base64')].join('$');
  }

  async verifyPassword(password: string, hashed: string): Promise<boolean> {
    const parts = hashed.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const [, rawCost, rawBlock, rawParallel, rawSalt, rawHash] = parts as [string, string, string, string, string, string];
    const cost = Number(rawCost);
    const block = Number(rawBlock);
    const parallel = Number(rawParallel);
    if (![cost, block, parallel].every((value) => Number.isInteger(value) && value > 0)) return false;
    const expected = Buffer.from(rawHash, 'base64');
    if (expected.length === 0) return false;
    try {
      const actual = await scryptAsync(password, Buffer.from(rawSalt, 'base64'), expected.length, {
        N: cost,
        r: block,
        p: parallel,
        maxmem: 256 * cost * block,
      });
      return actual.length === expected.length && timingSafeEqual(actual, expected);
    } catch {
      return false;
    }
  }

  unmetRequirements(password: string): string[] {
    const { config } = this;
    const unmet: string[] = [];
    if (password.length < config.PASSWORD_MIN_LENGTH) {
      unmet.push(`at least ${config.PASSWORD_MIN_LENGTH} characters`);
    }
    if (config.PASSWORD_REQUIRE_LOWERCASE && !/[a-z]/.test(password)) unmet.push('a lowercase letter');
    if (config.PASSWORD_REQUIRE_UPPERCASE && !/[A-Z]/.test(password)) unmet.push('an uppercase letter');
    if (config.PASSWORD_REQUIRE_DIGIT && !/[0-9]/.test(password)) unmet.push('a digit');
    if (config.PASSWORD_REQUIRE_SPECIAL && !/[^A-Za-z0-9]/.test(password)) unmet.push('a special character');
    return unmet;
  }

  validatePassword(password: string): void {
    const unmet = this.unmetRequirements(password);
    if (unmet.length > 0) throw new InvalidPasswordError(unmet);
  }

  async validatePasswordHistory(password: string, history: readonly string[]): Promise<void> {
    const recent = this.config.PASSWORD_HISTORY_COUNT === 0 ? [] : history.slice(-this.config.PASSWORD_HISTORY_COUNT);
    for (const previous of recent) {
      if (await this.verifyPassword(password, previous)) {
        throw new InvalidPasswordError(['not matching a recently used password']);
      }
    }
  }

  generatePassword(length = Math.max(this.config.PASSWORD_MIN_LENGTH, 16)): string {
    const { config } = this;
    const pools = [LOWERCASE, UPPERCASE, DIGITS, SPECIAL].filter((_, index) =>
      [config.PASSWORD_REQUIRE_LOWERCASE, config.PASSWORD_REQUIRE_UPPERCASE, config.PASSWORD_REQUIRE_DIGIT, config.PASSWORD_REQUIRE_SPECIAL][index] ?? false,
    );
    const alphabet = (pools.length === 0 ? [LOWERCASE, UPPERCASE, DIGITS] : pools).join('');
    const size = Math.max(length, config.PASSWORD_MIN_LENGTH, pools.length);
    const characters = pools.map((pool) => pool[randomInt(pool.length)] as string);
    while (characters.length < size) characters.push(alphabet[randomInt(alphabet.length)] as string);
    for (let index = characters.length - 1; index > 0; index -= 1) {
      const swap = randomInt(index + 1);
      [characters[index], characters[swap]] = [characters[swap] as string, characters[index] as string];
    }
    return characters.join('');
  }
}
