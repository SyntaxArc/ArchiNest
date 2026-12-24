import { above, atLeast, defineBooleanOrText, defineOptionalNumber, hideFields } from './section-fields.js';

export class KeycloakAdminConfigSection {
  IS_ENABLED = false;
  USERNAME = '';
  PASSWORD = '';
  REALM_NAME = 'master';
  CLIENT_ID = 'admin-cli';
  CLIENT_SECRET_KEY = '';

  constructor() {
    hideFields(this, ['PASSWORD', 'CLIENT_SECRET_KEY']);
  }
}

export class KeycloakTlsConfigSection {
  VERIFY_SSL: boolean | string = true;
  CLIENT_CERT_FILE = '';
  CLIENT_KEY_FILE = '';

  constructor() {
    defineBooleanOrText(this, 'VERIFY_SSL');
  }

  validate(): string[] {
    return this.CLIENT_KEY_FILE !== '' && this.CLIENT_CERT_FILE === ''
      ? ['KEYCLOAK__TLS__CLIENT_KEY_FILE requires KEYCLOAK__TLS__CLIENT_CERT_FILE']
      : [];
  }
}

export class KeycloakTokenValidationConfigSection {
  IS_REMOTE_ENABLED = true;
  LEEWAY_SECONDS = 0;
  VERIFY_ISSUER = true;
  EXPECTED_ISSUER = '';
  EXPECTED_AUDIENCE = '';
  REQUIRE_ORGANIZATION = false;

  validate(): string[] {
    return atLeast('KEYCLOAK__TOKEN_VALIDATION', this, { LEEWAY_SECONDS: 0 });
  }
}

export class KeycloakConfigSection {
  SERVER_URL = 'http://localhost:8080';
  REALM_NAME = 'master';
  CLIENT_ID = '';
  CLIENT_SECRET_KEY = '';
  TIMEOUT = 10;
  MAX_RETRIES = 1;
  declare POOL_MAXSIZE: number | undefined;
  PROXIES: Record<string, string> = {};
  CUSTOM_HEADERS: Record<string, string> = {};
  REMOTE_CACHE_TTL_SECONDS = 0;
  JWKS_CACHE_TTL_SECONDS = 3600;
  JWKS_MIN_REFETCH_SECONDS = 10;

  ADMIN = new KeycloakAdminConfigSection();
  TLS = new KeycloakTlsConfigSection();
  TOKEN_VALIDATION = new KeycloakTokenValidationConfigSection();

  constructor() {
    defineOptionalNumber(this, 'POOL_MAXSIZE');
    hideFields(this, ['CLIENT_SECRET_KEY', 'CUSTOM_HEADERS']);
  }

  get issuer(): string {
    const { EXPECTED_ISSUER } = this.TOKEN_VALIDATION;
    return EXPECTED_ISSUER !== '' ? EXPECTED_ISSUER : `${this.baseUrl}/realms/${this.REALM_NAME}`;
  }

  get baseUrl(): string {
    return this.SERVER_URL.replace(/\/+$/, '');
  }

  validate(): string[] {
    const issues = [
      ...above('KEYCLOAK', this, ['TIMEOUT']),
      ...atLeast('KEYCLOAK', this, { MAX_RETRIES: 0, POOL_MAXSIZE: 1 }),
    ];
    try {
      const url = new URL(this.SERVER_URL);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') issues.push('KEYCLOAK__SERVER_URL must use http or https');
    } catch {
      issues.push('KEYCLOAK__SERVER_URL must be a valid URL');
    }
    if (this.REALM_NAME.trim() === '') issues.push('KEYCLOAK__REALM_NAME must not be empty');
    for (const field of ['REMOTE_CACHE_TTL_SECONDS', 'JWKS_CACHE_TTL_SECONDS', 'JWKS_MIN_REFETCH_SECONDS'] as const) {
      if (!(this[field] >= 0)) issues.push(`KEYCLOAK__${field} must not be negative`);
    }
    return issues;
  }
}
