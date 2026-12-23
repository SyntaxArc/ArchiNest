import {
  CorsConfigSection,
  FormLimitsConfigSection,
  GzipConfigSection,
  HttpsRedirectConfigSection,
  TlsServerConfigSection,
  TrustedHostConfigSection,
} from './http-server.section.js';

export class HttpConfigSection {
  PROJECT_NAME = 'app';
  SERVE_HOST = '0.0.0.0';
  SERVE_PORT = 3000;
  RELOAD = false;
  GLOBAL_PREFIX = '';

  MAX_BODY_SIZE = -1;
  TIMEOUT_KEEP_ALIVE = 5;
  TIMEOUT_GRACEFUL_SHUTDOWN = -1;
  PROXY_HEADERS = true;
  FORWARDED_ALLOW_IPS: string[] = ['127.0.0.1'];
  SERVER_HEADER = true;

  CORS = new CorsConfigSection();
  GZIP = new GzipConfigSection();
  TRUSTED_HOST = new TrustedHostConfigSection();
  HTTPS_REDIRECT = new HttpsRedirectConfigSection();
  FORM_LIMITS = new FormLimitsConfigSection();
  TLS = new TlsServerConfigSection();

  validate(): string[] {
    const issues: string[] = [];
    const isValidPort = Number.isInteger(this.SERVE_PORT) && this.SERVE_PORT >= 0 && this.SERVE_PORT <= 65535;
    if (!isValidPort) issues.push('HTTP__SERVE_PORT must be an integer between 0 and 65535');
    if (!Number.isInteger(this.MAX_BODY_SIZE) || this.MAX_BODY_SIZE < -1) {
      issues.push('HTTP__MAX_BODY_SIZE must be a non-negative integer, or -1 to leave it unset');
    }
    if (this.TIMEOUT_KEEP_ALIVE < 0) issues.push('HTTP__TIMEOUT_KEEP_ALIVE must not be negative');
    return issues;
  }
}
