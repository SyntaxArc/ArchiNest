export class SQLiteConfigSection {
  DATABASE = ':memory:';
  BUSY_TIMEOUT_MS = 5000;
  FOREIGN_KEYS = false;
  SYNCHRONIZE = false;
  MIGRATIONS_RUN = false;
  MIGRATIONS_TABLE = 'migrations';
  LOGGING = false;
  COUNT_THRESHOLD = 10000;

  validate(): string[] {
    const issues: string[] = [];
    if (this.DATABASE === '') issues.push('SQLITE__DATABASE must not be empty');
    if (!Number.isInteger(this.BUSY_TIMEOUT_MS) || this.BUSY_TIMEOUT_MS < 0) {
      issues.push('SQLITE__BUSY_TIMEOUT_MS must be a non-negative integer');
    }
    if (!Number.isInteger(this.COUNT_THRESHOLD) || this.COUNT_THRESHOLD < 1) {
      issues.push('SQLITE__COUNT_THRESHOLD must be a positive integer');
    }
    return issues;
  }
}
