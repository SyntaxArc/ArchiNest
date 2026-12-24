import { randomInt } from 'node:crypto';
import { BaseConfig } from '../../configs/base.config.js';
import type { AuthConfigSection } from '../../configs/sections/auth.section.js';
import { InvalidPasswordError } from '../../models/errors/validation.errors.js';
import { hashPbkdf2, verifyHash } from './password-hash.js';
import type { Pbkdf2Settings } from './password-hash.js';

const LOWERCASE = 'abcdefghijklmnopqrstuvwxyz';
const UPPERCASE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DIGITS = '0123456789';

function pick(characters: string): string {
  return characters.charAt(randomInt(characters.length));
}

export class PasswordUtils {
  constructor(private readonly config: AuthConfigSection = BaseConfig.globalConfig().AUTH) {}

  private get hashing(): Pbkdf2Settings {
    const { HASH_ITERATIONS, SALT_LENGTH } = this.config.PASSWORD_POLICY;
    return { iterations: HASH_ITERATIONS, saltLength: SALT_LENGTH };
  }

  hashPassword(password: string): Promise<string> {
    return hashPbkdf2(password, this.hashing);
  }

  verifyPassword(password: string, storedPassword: string): Promise<boolean> {
    return verifyHash(password, storedPassword, this.hashing);
  }

  unmetRequirements(password: string): string[] {
    const policy = this.config.PASSWORD_POLICY;
    const special = policy.SPECIAL_CHARACTERS;
    const unmet: string[] = [];
    if (Array.from(password).length < policy.MIN_LENGTH) unmet.push(`Password must be at least ${policy.MIN_LENGTH} characters long.`);
    if (policy.REQUIRE_DIGIT && !/\p{Nd}/u.test(password)) unmet.push('Password must contain at least one digit.');
    if (policy.REQUIRE_LOWERCASE && !/\p{Ll}/u.test(password)) unmet.push('Password must contain at least one lowercase letter.');
    if (policy.REQUIRE_UPPERCASE && !/\p{Lu}/u.test(password)) unmet.push('Password must contain at least one uppercase letter.');
    if (policy.REQUIRE_SPECIAL && !Array.from(password).some((character) => special.includes(character))) {
      unmet.push(`Password must contain at least one special character: ${special}`);
    }
    return unmet;
  }

  validatePassword(password: string): void {
    const unmet = this.unmetRequirements(password);
    if (unmet.length > 0) throw new InvalidPasswordError(unmet);
  }

  async validatePasswordHistory(newPassword: string, passwordHistory: readonly string[]): Promise<void> {
    this.validatePassword(newPassword);
    const size = this.config.PASSWORD_POLICY.HISTORY_SIZE;
    for (const previous of size === 0 ? [] : passwordHistory.slice(-size)) {
      if (await this.verifyPassword(newPassword, previous)) throw new InvalidPasswordError(['Password has been used recently']);
    }
  }

  generatePassword(length = 0): string {
    const policy = this.config.PASSWORD_POLICY;
    const special = policy.SPECIAL_CHARACTERS;
    const characters: string[] = [];
    if (policy.REQUIRE_LOWERCASE) characters.push(pick(LOWERCASE));
    if (policy.REQUIRE_UPPERCASE) characters.push(pick(UPPERCASE));
    if (policy.REQUIRE_DIGIT) characters.push(pick(DIGITS));
    if (policy.REQUIRE_SPECIAL) characters.push(pick(special));
    const size = Math.max(length, policy.MIN_LENGTH);
    while (characters.length < size) characters.push(pick(LOWERCASE + UPPERCASE + DIGITS + special));
    for (let index = characters.length - 1; index > 0; index -= 1) {
      const swap = randomInt(index + 1);
      [characters[index], characters[swap]] = [characters[swap] as string, characters[index] as string];
    }
    return characters.join('');
  }
}
