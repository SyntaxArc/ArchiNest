export const SSL_MODES = ['disable', 'require', 'verify-ca', 'verify-full'] as const;

export type SslMode = (typeof SSL_MODES)[number];

export class PostgresConfigSection {
  HOST = 'localhost';
  PORT = 5432;
  USERNAME = 'postgres';
  PASSWORD = '';
  DATABASE = 'app';
  POOL_SIZE = 10;
  SSL_MODE: SslMode = 'disable';
  SSL_ROOT_CERT = '';
  SSL_CERT = '';
  SSL_KEY = '';
  APPLICATION_NAME = '';
  CONNECT_TIMEOUT_MS = 0;
  IDLE_TIMEOUT_MS = 0;
  STATEMENT_TIMEOUT_MS = 0;
  LOCK_TIMEOUT_MS = 0;

  validate(): string[] {
    const issues: string[] = [];
    if (!Number.isInteger(this.PORT) || this.PORT < 1 || this.PORT > 65535) {
      issues.push('POSTGRES__PORT must be an integer between 1 and 65535');
    }
    if (!Number.isInteger(this.POOL_SIZE) || this.POOL_SIZE < 1) {
      issues.push('POSTGRES__POOL_SIZE must be a positive integer');
    }
    if (!(SSL_MODES as readonly string[]).includes(this.SSL_MODE)) {
      issues.push(`POSTGRES__SSL_MODE must be one of ${SSL_MODES.join(', ')}`);
    }
    if ((this.SSL_CERT === '') !== (this.SSL_KEY === '')) {
      issues.push('POSTGRES__SSL_CERT and POSTGRES__SSL_KEY must be set together');
    }
    for (const field of ['CONNECT_TIMEOUT_MS', 'IDLE_TIMEOUT_MS', 'STATEMENT_TIMEOUT_MS', 'LOCK_TIMEOUT_MS'] as const) {
      if (!Number.isInteger(this[field]) || this[field] < 0) {
        issues.push(`POSTGRES__${field} must be a non-negative integer`);
      }
    }
    return issues;
  }
}
