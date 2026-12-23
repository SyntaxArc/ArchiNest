import { trackCountThreshold } from './count-threshold.js';
export const MYSQL_SSL_MODES = ['', 'required', 'verify_ca', 'verify_identity'] as const;

export type MySQLSslMode = (typeof MYSQL_SSL_MODES)[number];

const MYSQL_ISOLATION_LEVELS = ['READ UNCOMMITTED', 'READ COMMITTED', 'REPEATABLE READ', 'SERIALIZABLE'] as const;

export class MySQLConfigSection {
  HOST = 'localhost';
  PORT = 3306;
  USERNAME = 'root';
  PASSWORD = '';
  DATABASE = 'app';
  POOL_SIZE = 10;
  SSL_MODE: MySQLSslMode = '';
  SSL_CA = '';
  SSL_CERT = '';
  SSL_KEY = '';
  CONNECT_TIMEOUT_MS = 0;
  STATEMENT_TIMEOUT_MS = 0;
  LOCK_WAIT_TIMEOUT_SECONDS = 0;
  ISOLATION_LEVEL = 'REPEATABLE READ';
  SYNCHRONIZE = false;
  MIGRATIONS_RUN = false;
  MIGRATIONS_TABLE = 'migrations';
  LOGGING = false;
  declare COUNT_THRESHOLD: number;
  COUNT_CACHE_IS_ENABLED = false;
  COUNT_CACHE_MAX_SIZE = 1000;
  COUNT_CACHE_TTL_SECONDS = 60;

  constructor() {
    trackCountThreshold(this);
  }

  protected get prefix(): string {
    return 'MYSQL';
  }

  protected isolationIssues(): string[] {
    const level = this.ISOLATION_LEVEL.toUpperCase().replaceAll(/[_-]/g, ' ').trim();
    if (level === '' || (MYSQL_ISOLATION_LEVELS as readonly string[]).includes(level)) return [];
    return [`${this.prefix}__ISOLATION_LEVEL must be empty or one of ${MYSQL_ISOLATION_LEVELS.join(', ')}`];
  }

  validate(): string[] {
    const issues: string[] = [];
    const prefix = this.prefix;
    if (!Number.isInteger(this.PORT) || this.PORT < 1 || this.PORT > 65535) {
      issues.push(`${prefix}__PORT must be an integer between 1 and 65535`);
    }
    if (!Number.isInteger(this.POOL_SIZE) || this.POOL_SIZE < 1) {
      issues.push(`${prefix}__POOL_SIZE must be a positive integer`);
    }
    if (!(MYSQL_SSL_MODES as readonly string[]).includes(this.SSL_MODE)) {
      issues.push(`${prefix}__SSL_MODE must be empty or one of ${MYSQL_SSL_MODES.slice(1).join(', ')}`);
    }
    if (this.SSL_MODE === '' && (this.SSL_CA !== '' || this.SSL_CERT !== '' || this.SSL_KEY !== '')) {
      issues.push(`${prefix}__SSL_MODE is required when TLS files are set`);
    }
    if ((this.SSL_CERT === '') !== (this.SSL_KEY === '')) {
      issues.push(`${prefix}__SSL_CERT and ${prefix}__SSL_KEY must be set together`);
    }
    for (const field of ['CONNECT_TIMEOUT_MS', 'STATEMENT_TIMEOUT_MS', 'LOCK_WAIT_TIMEOUT_SECONDS'] as const) {
      if (!Number.isInteger(this[field]) || this[field] < 0) {
        issues.push(`${prefix}__${field} must be a non-negative integer`);
      }
    }
    issues.push(...this.isolationIssues());
    if (!Number.isInteger(this.COUNT_CACHE_MAX_SIZE) || this.COUNT_CACHE_MAX_SIZE < 1) {
      issues.push(`${prefix}__COUNT_CACHE_MAX_SIZE must be a positive integer`);
    }
    if (!Number.isInteger(this.COUNT_CACHE_TTL_SECONDS) || this.COUNT_CACHE_TTL_SECONDS < 1) {
      issues.push(`${prefix}__COUNT_CACHE_TTL_SECONDS must be a positive integer`);
    }
    return issues;
  }
}
