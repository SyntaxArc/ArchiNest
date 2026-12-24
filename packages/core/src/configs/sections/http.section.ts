import {
  CorsConfigSection,
  FormLimitsConfigSection,
  GzipConfigSection,
  HttpLimitsConfigSection,
  HttpsRedirectConfigSection,
  TlsServerConfigSection,
  TrustedHostConfigSection,
} from './http-server.section.js';
import { atLeast, defineOptionalNumber } from './section-fields.js';

export const PLACEHOLDER_PROJECT_NAME = 'project_name';

export class HttpConfigSection {
  PROJECT_NAME = PLACEHOLDER_PROJECT_NAME;
  API_PREFIX = '';
  SERVE_HOST = '0.0.0.0';
  SERVE_PORT = 3000;

  OPENAPI_URL = '';
  DOCS_URL = '';
  SWAGGER_UI_PARAMS: Record<string, unknown> = { docExpansion: 'none' };

  declare MAX_BODY_SIZE: number | undefined;
  TIMEOUT_KEEP_ALIVE = 5;
  declare TIMEOUT_GRACEFUL_SHUTDOWN: number | undefined;
  PROXY_HEADERS = true;
  FORWARDED_ALLOW_IPS: string[] = ['127.0.0.1'];
  ACCESS_LOG = true;
  DATE_HEADER = true;
  SERVER_HEADER = true;

  CORS = new CorsConfigSection();
  GZIP = new GzipConfigSection();
  TRUSTED_HOST = new TrustedHostConfigSection();
  HTTPS_REDIRECT = new HttpsRedirectConfigSection();
  FORM_LIMITS = new FormLimitsConfigSection();
  TLS = new TlsServerConfigSection();
  LIMITS = new HttpLimitsConfigSection();

  constructor() {
    defineOptionalNumber(this, 'MAX_BODY_SIZE');
    defineOptionalNumber(this, 'TIMEOUT_GRACEFUL_SHUTDOWN');
  }

  validate(): string[] {
    const issues = atLeast('HTTP', this, { MAX_BODY_SIZE: 0, TIMEOUT_GRACEFUL_SHUTDOWN: 0 });
    const isValidPort = Number.isInteger(this.SERVE_PORT) && this.SERVE_PORT >= 0 && this.SERVE_PORT <= 65535;
    if (!isValidPort) issues.push('HTTP__SERVE_PORT must be an integer between 0 and 65535');
    if (!(this.TIMEOUT_KEEP_ALIVE >= 0)) issues.push('HTTP__TIMEOUT_KEEP_ALIVE must not be negative');
    for (const field of ['OPENAPI_URL', 'DOCS_URL'] as const) {
      if (this[field] !== '' && !this[field].startsWith('/')) issues.push(`HTTP__${field} must start with "/"`);
    }
    return issues;
  }
}
