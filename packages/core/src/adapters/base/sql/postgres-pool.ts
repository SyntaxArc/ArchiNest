import type { PostgresConfigSection } from '../../../configs/sections/postgres.section.js';

export interface PostgresPoolSettings {
  max: number;
  connectionTimeoutMillis: number;
  maxLifetimeSeconds: number;
  idleTimeoutMillis?: number;
  statement_timeout?: number;
  lock_timeout?: number;
}

export function postgresPoolSettings(section: PostgresConfigSection): PostgresPoolSettings {
  return {
    max: section.POOL.SIZE + section.POOL.MAX_OVERFLOW,
    connectionTimeoutMillis: section.POOL.TIMEOUT * 1000,
    maxLifetimeSeconds: section.POOL.RECYCLE_SECONDS,
    ...(section.IDLE_TIMEOUT_MS === undefined ? {} : { idleTimeoutMillis: section.IDLE_TIMEOUT_MS }),
    ...(section.STATEMENT_TIMEOUT_MS === undefined ? {} : { statement_timeout: section.STATEMENT_TIMEOUT_MS }),
    ...(section.LOCK_TIMEOUT_MS === undefined ? {} : { lock_timeout: section.LOCK_TIMEOUT_MS }),
  };
}

export function withConnectTimeout<TClient extends new (...args: any[]) => object>(Client: TClient, seconds: number): TClient {
  const bounded = class extends Client {
    constructor(...args: any[]) {
      super(Object.assign(Object.create(args[0] as object) as object, { connectionTimeoutMillis: seconds * 1000 }));
    }
  };
  return bounded;
}
