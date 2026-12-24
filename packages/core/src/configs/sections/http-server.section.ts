import { atLeast, defineOptionalNumber } from './section-fields.js';

export class CorsConfigSection {
  ALLOW_CREDENTIALS = false;
  ALLOW_HEADERS: string[] = ['*'];
  ALLOW_METHODS: string[] = ['*'];
  ALLOW_ORIGIN_REGEX = '';
  ALLOW_ORIGINS: string[] = ['*'];
  EXPOSE_HEADERS: string[] = [];
  MAX_AGE = 600;

  validate(): string[] {
    const issues: string[] = [];
    if (this.MAX_AGE < 0) issues.push('HTTP__CORS__MAX_AGE must not be negative');
    try {
      new RegExp(this.ALLOW_ORIGIN_REGEX, 'u');
    } catch {
      issues.push('HTTP__CORS__ALLOW_ORIGIN_REGEX must be a valid regular expression');
      return issues;
    }
    if (this.ALLOW_CREDENTIALS && this.ALLOW_ORIGINS.includes('*')) {
      issues.push('HTTP__CORS: cors_wildcard_origin_with_credentials, list the allowed origins instead of "*"');
    }
    if (this.ALLOW_CREDENTIALS && this.matchesAnyOrigin) {
      issues.push('HTTP__CORS: cors_wildcard_origin_with_credentials, ALLOW_ORIGIN_REGEX matches any origin');
    }
    return issues;
  }

  get originExpression(): RegExp | undefined {
    return this.ALLOW_ORIGIN_REGEX === '' ? undefined : new RegExp(`^(?:${this.ALLOW_ORIGIN_REGEX})$`, 'u');
  }

  get matchesAnyOrigin(): boolean {
    return this.originExpression?.test('https://unlisted-origin.invalid') === true;
  }
}

export class GzipConfigSection {
  IS_ENABLED = false;
  MINIMUM_SIZE = 500;
  COMPRESSLEVEL = 6;

  validate(): string[] {
    const issues: string[] = [];
    if (this.MINIMUM_SIZE < 0) issues.push('HTTP__GZIP__MINIMUM_SIZE must not be negative');
    if (!Number.isInteger(this.COMPRESSLEVEL) || this.COMPRESSLEVEL < 1 || this.COMPRESSLEVEL > 9) {
      issues.push('HTTP__GZIP__COMPRESSLEVEL must be an integer between 1 and 9');
    }
    return issues;
  }
}

export class TrustedHostConfigSection {
  IS_ENABLED = false;
  ALLOWED_HOSTS: string[] = [];
  WWW_REDIRECT = true;

  validate(): string[] {
    const valid = this.ALLOWED_HOSTS.every((host) => host === '*' || /^(?:\*\.)?[^*]+$/.test(host));
    return valid ? [] : ['HTTP__TRUSTED_HOST__ALLOWED_HOSTS wildcards must look like "*.example.com"'];
  }
}

export class HttpsRedirectConfigSection {
  IS_ENABLED = false;
}

export class FormLimitsConfigSection {
  declare MAX_FIELDS: number | undefined;
  declare MAX_FILES: number | undefined;
  declare MAX_PART_SIZE: number | undefined;

  constructor() {
    for (const field of ['MAX_FIELDS', 'MAX_FILES', 'MAX_PART_SIZE'] as const) defineOptionalNumber(this, field);
  }

  validate(): string[] {
    return atLeast('HTTP__FORM_LIMITS', this, { MAX_FIELDS: 0, MAX_FILES: 0, MAX_PART_SIZE: 0 });
  }
}

export class HttpLimitsConfigSection {
  BACKLOG = 2048;
  declare CONCURRENCY: number | undefined;

  constructor() {
    defineOptionalNumber(this, 'CONCURRENCY');
  }

  validate(): string[] {
    return atLeast('HTTP__LIMITS', this, { BACKLOG: 1, CONCURRENCY: 1 });
  }
}

export class TlsServerConfigSection {
  KEYFILE = '';
  CERTFILE = '';
  CA_CERTS = '';

  validate(): string[] {
    return (this.KEYFILE === '') === (this.CERTFILE === '') ? [] : ['HTTP__TLS: ssl_keyfile_and_certfile_required_together'];
  }
}
