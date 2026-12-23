import { describe, expect, it } from 'vitest';
import { InvalidPasswordError } from '../../models/errors/validation.errors.js';
import { AuthConfigSection } from '../../configs/sections/auth.section.js';
import { PasswordUtils } from './password.utils.js';

function utils(overrides: Partial<AuthConfigSection> = {}): PasswordUtils {
  return new PasswordUtils(Object.assign(new AuthConfigSection(), { PASSWORD_HASH_COST: 1024 }, overrides));
}

describe('PasswordUtils', () => {
  it('hashes with a random salt and verifies', async () => {
    const passwords = utils();

    const first = await passwords.hashPassword('Correct-horse-9');
    const second = await passwords.hashPassword('Correct-horse-9');

    expect(first).not.toBe(second);
    expect(first.startsWith('scrypt$1024$8$1$')).toBe(true);
    await expect(passwords.verifyPassword('Correct-horse-9', first)).resolves.toBe(true);
    await expect(passwords.verifyPassword('Correct-horse-8', first)).resolves.toBe(false);
  });

  it('verifies hashes created with another cost', async () => {
    const hashed = await utils({ PASSWORD_HASH_COST: 2048 }).hashPassword('Correct-horse-9');

    await expect(utils({ PASSWORD_HASH_COST: 1024 }).verifyPassword('Correct-horse-9', hashed)).resolves.toBe(true);
  });

  it.each(['', 'plain', 'bcrypt$a$b$c$d$e', 'scrypt$x$8$1$c2FsdA==$aGFzaA==', 'scrypt$1024$8$1$c2FsdA==', 'scrypt$3$8$1$c2FsdA==$aGFzaA=='])(
    'treats malformed hash %j as a mismatch',
    async (hashed) => {
      await expect(utils().verifyPassword('anything', hashed)).resolves.toBe(false);
    },
  );

  it('lists every unmet requirement', () => {
    const passwords = utils();

    expect(passwords.unmetRequirements('Correct-horse-9')).toEqual([]);
    expect(passwords.unmetRequirements('abc')).toEqual([
      'at least 12 characters',
      'an uppercase letter',
      'a digit',
      'a special character',
    ]);
    expect(passwords.unmetRequirements('ABCDEFGHIJKL1!')).toEqual(['a lowercase letter']);
  });

  it('throws InvalidPasswordError carrying the requirements', () => {
    const passwords = utils();

    expect(() => passwords.validatePassword('Correct-horse-9')).not.toThrow();
    try {
      passwords.validatePassword('short');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidPasswordError);
      expect((error as InvalidPasswordError).details).toEqual({
        requirements: ['at least 12 characters', 'an uppercase letter', 'a digit', 'a special character'],
      });
      expect((error as InvalidPasswordError).httpStatus).toBe(400);
    }
  });

  it('honours relaxed policies', () => {
    const passwords = utils({
      PASSWORD_MIN_LENGTH: 6,
      PASSWORD_REQUIRE_DIGIT: false,
      PASSWORD_REQUIRE_SPECIAL: false,
      PASSWORD_REQUIRE_UPPERCASE: false,
    });

    expect(passwords.unmetRequirements('abcdef')).toEqual([]);
  });

  it('rejects a password found in the recent history only', async () => {
    const passwords = utils({ PASSWORD_HISTORY_COUNT: 2 });
    const [oldest, middle, newest] = await Promise.all(
      ['Oldest-pass-1!', 'Middle-pass-2!', 'Newest-pass-3!'].map((value) => passwords.hashPassword(value)),
    );
    const history = [oldest as string, middle as string, newest as string];

    await expect(passwords.validatePasswordHistory('Newest-pass-3!', history)).rejects.toBeInstanceOf(InvalidPasswordError);
    await expect(passwords.validatePasswordHistory('Middle-pass-2!', history)).rejects.toBeInstanceOf(InvalidPasswordError);
    await expect(passwords.validatePasswordHistory('Oldest-pass-1!', history)).resolves.toBeUndefined();
    await expect(passwords.validatePasswordHistory('Brand-new-pass-4!', history)).resolves.toBeUndefined();
  });

  it('skips the history check when it is disabled', async () => {
    const passwords = utils({ PASSWORD_HISTORY_COUNT: 0 });
    const hashed = await passwords.hashPassword('Same-pass-1!');

    await expect(passwords.validatePasswordHistory('Same-pass-1!', [hashed])).resolves.toBeUndefined();
  });

  it('generates passwords that satisfy the policy', () => {
    const passwords = utils();

    for (let run = 0; run < 25; run += 1) {
      const generated = passwords.generatePassword();
      expect(generated.length).toBeGreaterThanOrEqual(16);
      expect(passwords.unmetRequirements(generated)).toEqual([]);
    }
    expect(passwords.generatePassword(30)).toHaveLength(30);
    expect(passwords.generatePassword()).not.toBe(passwords.generatePassword());
  });

  it('generates a password that still meets a stricter minimum length', () => {
    const passwords = utils({ PASSWORD_MIN_LENGTH: 40 });

    expect(passwords.generatePassword(8)).toHaveLength(40);
  });

  it('generates a usable password when no class is required', () => {
    const passwords = utils({
      PASSWORD_REQUIRE_DIGIT: false,
      PASSWORD_REQUIRE_LOWERCASE: false,
      PASSWORD_REQUIRE_SPECIAL: false,
      PASSWORD_REQUIRE_UPPERCASE: false,
    });

    expect(passwords.generatePassword()).toHaveLength(16);
  });
});

describe('verifyPassword with a truncated hash', () => {
  it('refuses a stored value whose derived key is empty', async () => {
    const utils = new PasswordUtils(new AuthConfigSection());
    await expect(utils.verifyPassword('anything', 'scrypt$16384$8$1$c2FsdA==$')).resolves.toBe(false);
  });
});
