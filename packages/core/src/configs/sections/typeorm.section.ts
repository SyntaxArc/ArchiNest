import { trackCountThreshold } from './count-threshold.js';
import { PostgresConfigSection } from './postgres.section.js';

export class TypeOrmConfigSection extends PostgresConfigSection {
  SCHEMA = 'public';
  SLOW_QUERY_MS = 0;
  LOGGING = false;
  SYNCHRONIZE = false;
  MIGRATIONS_RUN = false;
  MIGRATIONS_TABLE = 'migrations';
  declare COUNT_THRESHOLD: number;
  COUNT_CACHE_IS_ENABLED = false;
  COUNT_CACHE_MAX_SIZE = 1000;
  COUNT_CACHE_TTL_SECONDS = 60;

  constructor() {
    super();
    trackCountThreshold(this);
  }

  override validate(): string[] {
    const issues = super.validate();
    if (this.SCHEMA === '') {
      issues.push('POSTGRES__SCHEMA must not be empty');
    }
    if (!Number.isInteger(this.SLOW_QUERY_MS) || this.SLOW_QUERY_MS < 0) {
      issues.push('POSTGRES__SLOW_QUERY_MS must be a non-negative integer');
    }
    if (!Number.isInteger(this.COUNT_THRESHOLD) || this.COUNT_THRESHOLD < 1) {
      issues.push('POSTGRES__COUNT_THRESHOLD must be a positive integer');
    }
    if (!Number.isInteger(this.COUNT_CACHE_MAX_SIZE) || this.COUNT_CACHE_MAX_SIZE < 1) {
      issues.push('POSTGRES__COUNT_CACHE_MAX_SIZE must be a positive integer');
    }
    if (!Number.isInteger(this.COUNT_CACHE_TTL_SECONDS) || this.COUNT_CACHE_TTL_SECONDS < 1) {
      issues.push('POSTGRES__COUNT_CACHE_TTL_SECONDS must be a positive integer');
    }
    return issues;
  }
}

export type TypeOrmConnectionConfig = Pick<
  PostgresConfigSection,
  'HOST' | 'PORT' | 'USERNAME' | 'PASSWORD' | 'DATABASE' | 'POOL_SIZE'
> &
  Partial<Omit<TypeOrmConfigSection, 'HOST' | 'PORT' | 'USERNAME' | 'PASSWORD' | 'DATABASE' | 'POOL_SIZE' | 'validate'>>;
