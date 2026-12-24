import { above, atLeast, hideFields } from './section-fields.js';

export const JWT_ALGORITHMS = [
  'HS256', 'HS384', 'HS512',
  'RS256', 'RS384', 'RS512',
  'PS256', 'PS384', 'PS512',
  'ES256', 'ES384', 'ES512',
] as const;

export const TOTP_HASH_ALGORITHMS = ['SHA1', 'SHA256', 'SHA512'] as const;

export const PLACEHOLDER_ISSUER = 'your-app-name';

const MIN_SECRET_LENGTH = 32;

export class JwtConfigSection {
  ACCESS_TOKEN_EXPIRES_IN = 3600;
  REFRESH_TOKEN_EXPIRES_IN = 86400;
  ALGORITHM = 'HS256';
  ISSUER = PLACEHOLDER_ISSUER;
  AUDIENCE = 'your-app-audience';
  TOKEN_VERSION = 1;
  LEEWAY = 0;
  ENABLE_JTI_CLAIM = true;
  ENABLE_TOKEN_ROTATION = true;
  REFRESH_TOKEN_REUSE_INTERVAL = 60;

  validate(): string[] {
    const issues = [
      ...atLeast('AUTH__JWT', this, { LEEWAY: 0, REFRESH_TOKEN_REUSE_INTERVAL: 0 }),
      ...above('AUTH__JWT', this, ['ACCESS_TOKEN_EXPIRES_IN', 'REFRESH_TOKEN_EXPIRES_IN']),
    ];
    if (!(JWT_ALGORITHMS as readonly string[]).includes(this.ALGORITHM)) {
      issues.push(`AUTH__JWT__ALGORITHM must be one of ${JWT_ALGORITHMS.join(', ')}`);
    }
    if (this.ISSUER === '') issues.push('AUTH__JWT__ISSUER must not be empty');
    if (this.AUDIENCE === '') issues.push('AUTH__JWT__AUDIENCE must not be empty');
    if (!Number.isInteger(this.TOKEN_VERSION)) issues.push('AUTH__JWT__TOKEN_VERSION must be an integer');
    return issues;
  }
}

export class TotpConfigSection {
  SECRET_KEY = '';
  ISSUER = '';
  HASH_ALGORITHM = 'SHA1';
  LENGTH = 6;
  EXPIRES_IN = 300;
  TIME_STEP = 30;
  VERIFICATION_WINDOW = 1;
  MAX_ATTEMPTS = 3;
  LOCKOUT_TIME = 300;

  constructor() {
    hideFields(this, ['SECRET_KEY']);
  }

  validate(): string[] {
    const issues = atLeast('AUTH__TOTP', this, {
      EXPIRES_IN: 1,
      TIME_STEP: 1,
      VERIFICATION_WINDOW: 0,
      MAX_ATTEMPTS: 1,
      LOCKOUT_TIME: 0,
    });
    if (this.LENGTH < 6 || this.LENGTH > 8) issues.push('AUTH__TOTP__LENGTH must be between 6 and 8');
    if (!(TOTP_HASH_ALGORITHMS as readonly string[]).includes(this.HASH_ALGORITHM)) {
      issues.push(`AUTH__TOTP__HASH_ALGORITHM must be one of ${TOTP_HASH_ALGORITHMS.join(', ')}`);
    }
    return issues;
  }
}

export class RateLimitsConfigSection {
  LOGIN = 5;
  TOTP = 3;
  PASSWORD_RESET = 3;

  validate(): string[] {
    return atLeast('AUTH__RATE_LIMITS', this, { LOGIN: 1, TOTP: 1, PASSWORD_RESET: 1 });
  }
}

export class PasswordPolicyConfigSection {
  HASH_ITERATIONS = 600_000;
  MIN_LENGTH = 12;
  REQUIRE_DIGIT = true;
  REQUIRE_LOWERCASE = true;
  REQUIRE_SPECIAL = true;
  REQUIRE_UPPERCASE = true;
  SALT_LENGTH = 16;
  SPECIAL_CHARACTERS = '!@#$%^&*()-_+=';
  HISTORY_SIZE = 3;

  validate(): string[] {
    return atLeast('AUTH__PASSWORD_POLICY', this, { HASH_ITERATIONS: 1, MIN_LENGTH: 8, SALT_LENGTH: 8, HISTORY_SIZE: 0 });
  }
}

export class AuthConfigSection {
  SECRET_KEY = '';
  JWT = new JwtConfigSection();
  TOTP = new TotpConfigSection();
  RATE_LIMITS = new RateLimitsConfigSection();
  PASSWORD_POLICY = new PasswordPolicyConfigSection();

  constructor() {
    hideFields(this, ['SECRET_KEY']);
  }

  validate(): string[] {
    const isTooShort = this.JWT.ALGORITHM.startsWith('HS') && this.SECRET_KEY !== '' && this.SECRET_KEY.length < MIN_SECRET_LENGTH;
    return isTooShort ? [`AUTH__SECRET_KEY must be at least ${MIN_SECRET_LENGTH} characters`] : [];
  }
}
