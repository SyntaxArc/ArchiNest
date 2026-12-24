import { trackCountThreshold } from './count-threshold.js';
import { atLeast, hideFields } from './section-fields.js';

export class SqlPoolConfigSection {
  SIZE = 20;
  MAX_OVERFLOW = 1;
  TIMEOUT = 30;
  RECYCLE_SECONDS = 600;
}

export class SqlCountCacheConfigSection {
  IS_ENABLED = false;
  MAX_SIZE = 1000;
  TTL_SECONDS = 60;
}

export abstract class SqlConfigSection {
  HOST = 'localhost';
  PORT = 0;
  USERNAME = '';
  PASSWORD = '';
  DATABASE = 'app';
  ISOLATION_LEVEL = '';
  ECHO = false;
  SYNCHRONIZE = false;
  MIGRATIONS_RUN = false;
  MIGRATIONS_TABLE = 'migrations';
  declare COUNT_THRESHOLD: number;

  POOL = new SqlPoolConfigSection();
  COUNT_CACHE = new SqlCountCacheConfigSection();

  constructor() {
    trackCountThreshold(this);
    hideFields(this, ['PASSWORD']);
  }

  protected abstract get prefix(): string;

  protected abstract get isolationLevels(): readonly string[];

  protected get normalizedIsolationLevel(): string {
    return this.ISOLATION_LEVEL.toUpperCase().replaceAll(/[_-]/g, ' ').trim();
  }

  protected isolationIssues(): string[] {
    const level = this.normalizedIsolationLevel;
    if (level === '' || this.isolationLevels.includes(level)) return [];
    return [`${this.prefix}__ISOLATION_LEVEL must be empty or one of ${this.isolationLevels.join(', ')}`];
  }

  validate(): string[] {
    return [
      ...atLeast(this.prefix, this, { COUNT_THRESHOLD: 0 }),
      ...atLeast(`${this.prefix}__POOL`, this.POOL, { SIZE: 1, MAX_OVERFLOW: 0, TIMEOUT: 1, RECYCLE_SECONDS: 0 }),
      ...atLeast(`${this.prefix}__COUNT_CACHE`, this.COUNT_CACHE, { MAX_SIZE: 1, TTL_SECONDS: 1 }),
      ...this.isolationIssues(),
    ];
  }
}

export function portIssues(prefix: string, port: number): string[] {
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? [] : [`${prefix}__PORT must be an integer between 1 and 65535`];
}
