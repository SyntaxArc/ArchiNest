import { pbkdf2Sync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AuthConfigSection } from '../../configs/sections/auth.section.js';
import type { PasswordPolicyConfigSection } from '../../configs/sections/auth.section.js';
import { InvalidPasswordError } from '../../models/errors/validation.errors.js';
import { PasswordUtils } from './password.utils.js';

const ARCHIPY_HASH = 'pbkdf2_sha256$1000$AAECAwQFBgcICQoLDA0ODw==$';

function utils(policy: Partial<PasswordPolicyConfigSection> = {}): PasswordUtils {
  const config = new AuthConfigSection();
  Object.assign(config.PASSWORD_POLICY, { HASH_ITERATIONS: 1000 }, policy);
  return new PasswordUtils(config);
}

function requirementsOf(action: () => void): unknown {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(InvalidPasswordError);
    return (error as InvalidPasswordError).details?.['requirements'];
  }
  return undefined;
}

describe('hashPassword and verifyPassword', () => {
  it('hashes in the format of ArchiPy with a random salt', async () => {
    const passwords = utils();

    const [first, second] = await Promise.all([passwords.hashPassword('Correct-horse-9'), passwords.hashPassword('Correct-horse-9')]);

    expect(first).not.toBe(second);
    expect(first).toMatch(/^pbkdf2_sha256\$1000\$[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{43}=$/);
    await expect(passwords.verifyPassword('Correct-horse-9', first)).resolves.toBe(true);
    await expect(passwords.verifyPassword('Correct-horse-8', first)).resolves.toBe(false);
  });

  it('verifies a hash ArchiPy stored, whatever the settings are now', async () => {
    const salt = Buffer.from('AAECAwQFBgcICQoLDA0ODw==', 'base64');
    const stored = `${ARCHIPY_HASH}${pbkdf2Sync('Correct-horse-9', salt, 1000, 32, 'sha256').toString('base64')}`;

    await expect(utils({ HASH_ITERATIONS: 5, SALT_LENGTH: 32 }).verifyPassword('Correct-horse-9', stored)).resolves.toBe(true);
  });

  it.each([1000, 100_000])('verifies the old ArchiPy format hashed with %i iterations', async (iterations) => {
    const salt = Buffer.alloc(16, 7);
    const legacy = Buffer.concat([salt, pbkdf2Sync('Correct-horse-9', salt, iterations, 32, 'sha256')]).toString('base64');

    await expect(utils().verifyPassword('Correct-horse-9', legacy)).resolves.toBe(true);
    await expect(utils().verifyPassword('Correct-horse-8', legacy)).resolves.toBe(false);
  });

  it('verifies the scrypt hashes of ArchiNest 0.1', async () => {
    const stored = 'scrypt$1024$8$1$c2FsdHNhbHRzYWx0c2FsdA==$';
    const { scryptSync } = await import('node:crypto');
    const hash = scryptSync('Correct-horse-9', Buffer.from('saltsaltsaltsalt'), 64, { N: 1024, r: 8, p: 1 }).toString('base64');

    await expect(utils().verifyPassword('Correct-horse-9', `${stored}${hash}`)).resolves.toBe(true);
    await expect(utils().verifyPassword('Correct-horse-8', `${stored}${hash}`)).resolves.toBe(false);
  });

  it.each([
    '',
    'plain',
    'bcrypt$a$b$c$d$e',
    'pbkdf2_sha256$1000$c2FsdA==',
    'pbkdf2_sha256$0$c2FsdA==$aGFzaA==',
    'pbkdf2_sha256$x$c2FsdA==$aGFzaA==',
    'pbkdf2_sha256$1000$c2FsdA==$',
    'scrypt$x$8$1$c2FsdA==$aGFzaA==',
    'scrypt$1024$8$1$c2FsdA==',
    'scrypt$3$8$1$c2FsdA==$aGFzaA==',
    'scrypt$1024$8$1$c2FsdA==$',
  ])('treats the malformed hash %j as a mismatch', async (stored) => {
    await expect(utils().verifyPassword('anything', stored)).resolves.toBe(false);
  });
});

describe('validatePassword', () => {
  it('lists every unmet requirement', () => {
    const passwords = utils();

    expect(requirementsOf(() => passwords.validatePassword('Correct-horse-9'))).toBeUndefined();
    expect(requirementsOf(() => passwords.validatePassword('abc'))).toEqual([
      'Password must be at least 12 characters long.',
      'Password must contain at least one digit.',
      'Password must contain at least one uppercase letter.',
      'Password must contain at least one special character: !@#$%^&*()-_+=',
    ]);
  });

  it('counts only the configured special characters', () => {
    expect(utils().unmetRequirements('Correct horse 9')).toHaveLength(1);
    expect(utils({ SPECIAL_CHARACTERS: '~' }).unmetRequirements('Correct~horse~9')).toEqual([]);
  });

  it('knows letters and digits of other alphabets', () => {
    expect(utils({ REQUIRE_SPECIAL: false }).unmetRequirements('Ñandúñandúñ۱۲')).toEqual([]);
  });

  it('honours relaxed policies', () => {
    const passwords = utils({ MIN_LENGTH: 6, REQUIRE_DIGIT: false, REQUIRE_SPECIAL: false, REQUIRE_UPPERCASE: false });

    expect(passwords.unmetRequirements('abcdef')).toEqual([]);
  });
});

describe('validatePasswordHistory', () => {
  it('checks the policy first', async () => {
    await expect(utils().validatePasswordHistory('short', [])).rejects.toBeInstanceOf(InvalidPasswordError);
  });

  it('rejects a password found in the recent history only', async () => {
    const passwords = utils({ HISTORY_SIZE: 2 });
    const history = await Promise.all(['Oldest-pass-1!', 'Middle-pass-2!', 'Newest-pass-3!'].map((value) => passwords.hashPassword(value)));

    await expect(passwords.validatePasswordHistory('Newest-pass-3!', history)).rejects.toBeInstanceOf(InvalidPasswordError);
    await expect(passwords.validatePasswordHistory('Middle-pass-2!', history)).rejects.toBeInstanceOf(InvalidPasswordError);
    await expect(passwords.validatePasswordHistory('Oldest-pass-1!', history)).resolves.toBeUndefined();
  });

  it('accepts everything when the size is zero', async () => {
    const passwords = utils({ HISTORY_SIZE: 0 });
    const stored = await passwords.hashPassword('Same-pass-1!');

    await expect(passwords.validatePasswordHistory('Same-pass-1!', [stored])).resolves.toBeUndefined();
  });
});

describe('generatePassword', () => {
  it('satisfies the policy', () => {
    const passwords = utils();

    for (let run = 0; run < 25; run += 1) {
      const generated = passwords.generatePassword();
      expect(generated).toHaveLength(12);
      expect(passwords.unmetRequirements(generated)).toEqual([]);
    }
    expect(passwords.generatePassword(30)).toHaveLength(30);
    expect(passwords.generatePassword()).not.toBe(passwords.generatePassword());
  });

  it('never goes below the minimum length and works when no class is required', () => {
    const relaxed = { REQUIRE_DIGIT: false, REQUIRE_LOWERCASE: false, REQUIRE_SPECIAL: false, REQUIRE_UPPERCASE: false };

    expect(utils({ MIN_LENGTH: 40 }).generatePassword(8)).toHaveLength(40);
    expect(utils(relaxed).generatePassword()).toHaveLength(12);
  });
});
