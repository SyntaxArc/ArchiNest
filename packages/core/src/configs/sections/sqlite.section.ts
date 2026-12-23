import { trackCountThreshold } from './count-threshold.js';
export class SQLiteConfigSection {
  DATABASE = ':memory:';
  BUSY_TIMEOUT_MS = 5000;
  FOREIGN_KEYS = false;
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

  validate(): string[] {
    const issues: string[] = [];
    if (this.DATABASE === '') issues.push('SQLITE__DATABASE must not be empty');
    if (!Number.isInteger(this.BUSY_TIMEOUT_MS) || this.BUSY_TIMEOUT_MS < 0) {
      issues.push('SQLITE__BUSY_TIMEOUT_MS must be a non-negative integer');
    }
    if (!Number.isInteger(this.COUNT_THRESHOLD) || this.COUNT_THRESHOLD < 1) {
      issues.push('SQLITE__COUNT_THRESHOLD must be a positive integer');
    }
    if (!Number.isInteger(this.COUNT_CACHE_MAX_SIZE) || this.COUNT_CACHE_MAX_SIZE < 1) {
      issues.push('SQLITE__COUNT_CACHE_MAX_SIZE must be a positive integer');
    }
    if (!Number.isInteger(this.COUNT_CACHE_TTL_SECONDS) || this.COUNT_CACHE_TTL_SECONDS < 1) {
      issues.push('SQLITE__COUNT_CACHE_TTL_SECONDS must be a positive integer');
    }
    return issues;
  }
}
