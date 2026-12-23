export class KeycloakConfigSection {
  SERVER_URL = 'http://localhost:8080';
  REALM = 'master';
  CLIENT_ID = '';
  CLIENT_SECRET = '';

  ADMIN_REALM = 'master';
  ADMIN_CLIENT_ID = 'admin-cli';
  ADMIN_CLIENT_SECRET = '';
  ADMIN_USERNAME = '';
  ADMIN_PASSWORD = '';

  VERIFY_SSL = true;
  CA_FILE = '';
  CLIENT_CERT_FILE = '';
  CLIENT_KEY_FILE = '';

  TIMEOUT_SECONDS = 10;
  MAX_RETRIES = 1;

  JWKS_CACHE_TTL_SECONDS = 3600;
  JWKS_MIN_REFETCH_SECONDS = 10;

  TOKEN_LEEWAY_SECONDS = 0;
  VERIFY_ISSUER = true;
  EXPECTED_ISSUER = '';
  EXPECTED_AUDIENCE = '';

  REMOTE_INTROSPECTION = false;
  REMOTE_CACHE_TTL_SECONDS = 0;
  REQUIRE_ORGANIZATION = false;

  get issuer(): string {
    return this.EXPECTED_ISSUER !== '' ? this.EXPECTED_ISSUER : `${this.baseUrl}/realms/${this.REALM}`;
  }

  get baseUrl(): string {
    return this.SERVER_URL.replace(/\/+$/, '');
  }

  validate(): string[] {
    const issues: string[] = [];
    try {
      const url = new URL(this.SERVER_URL);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        issues.push('KEYCLOAK__SERVER_URL must use http or https');
      }
    } catch {
      issues.push('KEYCLOAK__SERVER_URL must be a valid URL');
    }
    if (this.REALM.trim() === '') issues.push('KEYCLOAK__REALM must not be empty');
    if (!(this.TIMEOUT_SECONDS > 0)) issues.push('KEYCLOAK__TIMEOUT_SECONDS must be greater than 0');
    if (!Number.isInteger(this.MAX_RETRIES) || this.MAX_RETRIES < 0) {
      issues.push('KEYCLOAK__MAX_RETRIES must be a non-negative integer');
    }
    if (this.JWKS_CACHE_TTL_SECONDS < 0) issues.push('KEYCLOAK__JWKS_CACHE_TTL_SECONDS must not be negative');
    if (this.JWKS_MIN_REFETCH_SECONDS < 0) issues.push('KEYCLOAK__JWKS_MIN_REFETCH_SECONDS must not be negative');
    if (this.TOKEN_LEEWAY_SECONDS < 0) issues.push('KEYCLOAK__TOKEN_LEEWAY_SECONDS must not be negative');
    if (this.REMOTE_CACHE_TTL_SECONDS < 0) issues.push('KEYCLOAK__REMOTE_CACHE_TTL_SECONDS must not be negative');
    if ((this.CLIENT_CERT_FILE === '') !== (this.CLIENT_KEY_FILE === '')) {
      issues.push('KEYCLOAK__CLIENT_CERT_FILE and KEYCLOAK__CLIENT_KEY_FILE must be set together');
    }
    return issues;
  }
}
