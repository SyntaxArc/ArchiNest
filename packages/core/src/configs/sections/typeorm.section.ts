import { PostgresConfigSection } from './postgres.section.js';

export const SSL_MODES = ['disable', 'require', 'verify-ca', 'verify-full'] as const;

export type SslMode = (typeof SSL_MODES)[number];

export class TypeOrmConfigSection extends PostgresConfigSection {
  SCHEMA = 'public';
  SSL_MODE: SslMode = 'disable';
  SSL_ROOT_CERT = '';
  SSL_CERT = '';
  SSL_KEY = '';
  APPLICATION_NAME = '';
  CONNECT_TIMEOUT_MS = 0;
  IDLE_TIMEOUT_MS = 0;
  STATEMENT_TIMEOUT_MS = 0;
  LOCK_TIMEOUT_MS = 0;
  SLOW_QUERY_MS = 0;
  LOGGING = false;
  SYNCHRONIZE = false;
  MIGRATIONS_RUN = false;
  MIGRATIONS_TABLE = 'migrations';
  COUNT_THRESHOLD = 10000;

  override validate(): string[] {
    const issues = super.validate();
    if (!(SSL_MODES as readonly string[]).includes(this.SSL_MODE)) {
      issues.push(`POSTGRES__SSL_MODE must be one of ${SSL_MODES.join(', ')}`);
    }
    if ((this.SSL_CERT === '') !== (this.SSL_KEY === '')) {
      issues.push('POSTGRES__SSL_CERT and POSTGRES__SSL_KEY must be set together');
    }
    if (this.SCHEMA === '') {
      issues.push('POSTGRES__SCHEMA must not be empty');
    }
    for (const field of [
      'CONNECT_TIMEOUT_MS',
      'IDLE_TIMEOUT_MS',
      'STATEMENT_TIMEOUT_MS',
      'LOCK_TIMEOUT_MS',
      'SLOW_QUERY_MS',
    ] as const) {
      if (!Number.isInteger(this[field]) || this[field] < 0) {
        issues.push(`POSTGRES__${field} must be a non-negative integer`);
      }
    }
    if (!Number.isInteger(this.COUNT_THRESHOLD) || this.COUNT_THRESHOLD < 1) {
      issues.push('POSTGRES__COUNT_THRESHOLD must be a positive integer');
    }
    return issues;
  }
}

export type TypeOrmConnectionConfig = Pick<
  PostgresConfigSection,
  'HOST' | 'PORT' | 'USERNAME' | 'PASSWORD' | 'DATABASE' | 'POOL_SIZE'
> &
  Partial<Omit<TypeOrmConfigSection, keyof PostgresConfigSection | 'validate'>>;
