export const JWT_ALGORITHMS = ['HS256', 'HS384', 'HS512'] as const;

export class AuthConfigSection {
  JWT_SECRET_KEY = '';
  JWT_ALGORITHM = 'HS256';
  JWT_ISSUER = 'your-app-name';
  JWT_AUDIENCE = 'your-app-audience';
  JWT_TOKEN_VERSION = 1;
  JWT_LEEWAY_SECONDS = 0;
  JWT_ENABLE_JTI_CLAIM = true;
  ACCESS_TOKEN_EXPIRES_IN_SECONDS = 3600;
  REFRESH_TOKEN_EXPIRES_IN_SECONDS = 86400;

  PASSWORD_MIN_LENGTH = 12;
  PASSWORD_REQUIRE_DIGIT = true;
  PASSWORD_REQUIRE_LOWERCASE = true;
  PASSWORD_REQUIRE_UPPERCASE = true;
  PASSWORD_REQUIRE_SPECIAL = true;
  PASSWORD_HISTORY_COUNT = 5;
  PASSWORD_HASH_COST = 16384;

  TOTP_SECRET_KEY = '';
  TOTP_ISSUER = '';
  TOTP_DIGITS = 6;
  TOTP_PERIOD_SECONDS = 30;
  TOTP_WINDOW = 1;

  validate(): string[] {
    const issues: string[] = [];
    if (this.JWT_SECRET_KEY !== '' && this.JWT_SECRET_KEY.length < 32) {
      issues.push('AUTH__JWT_SECRET_KEY must be at least 32 characters');
    }
    if (!(JWT_ALGORITHMS as readonly string[]).includes(this.JWT_ALGORITHM)) {
      issues.push(`AUTH__JWT_ALGORITHM must be one of ${JWT_ALGORITHMS.join(', ')}`);
    }
    if (this.JWT_ISSUER === '') issues.push('AUTH__JWT_ISSUER must not be empty');
    if (this.JWT_AUDIENCE === '') issues.push('AUTH__JWT_AUDIENCE must not be empty');
    if (!Number.isInteger(this.JWT_TOKEN_VERSION)) issues.push('AUTH__JWT_TOKEN_VERSION must be an integer');
    if (!(this.JWT_LEEWAY_SECONDS >= 0)) issues.push('AUTH__JWT_LEEWAY_SECONDS must not be negative');
    if (!(this.ACCESS_TOKEN_EXPIRES_IN_SECONDS > 0)) {
      issues.push('AUTH__ACCESS_TOKEN_EXPIRES_IN_SECONDS must be greater than 0');
    }
    if (!(this.REFRESH_TOKEN_EXPIRES_IN_SECONDS > 0)) {
      issues.push('AUTH__REFRESH_TOKEN_EXPIRES_IN_SECONDS must be greater than 0');
    }
    if (!Number.isInteger(this.PASSWORD_MIN_LENGTH) || this.PASSWORD_MIN_LENGTH < 4) {
      issues.push('AUTH__PASSWORD_MIN_LENGTH must be an integer of at least 4');
    }
    if (this.PASSWORD_HISTORY_COUNT < 0) issues.push('AUTH__PASSWORD_HISTORY_COUNT must not be negative');
    if (!Number.isInteger(this.PASSWORD_HASH_COST) || this.PASSWORD_HASH_COST < 2 || (this.PASSWORD_HASH_COST & (this.PASSWORD_HASH_COST - 1)) !== 0) {
      issues.push('AUTH__PASSWORD_HASH_COST must be a power of two');
    }
    if (this.TOTP_DIGITS < 6 || this.TOTP_DIGITS > 8) issues.push('AUTH__TOTP_DIGITS must be between 6 and 8');
    if (!(this.TOTP_PERIOD_SECONDS > 0)) issues.push('AUTH__TOTP_PERIOD_SECONDS must be greater than 0');
    if (this.TOTP_WINDOW < 0) issues.push('AUTH__TOTP_WINDOW must not be negative');
    return issues;
  }
}
