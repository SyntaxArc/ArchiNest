import { postgresTlsOptions } from '@archinest/core';
import type { PostgresConfigSection, PostgresTlsOptions } from '@archinest/core';

export interface PostgresPoolConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  max: number;
  ssl: false | PostgresTlsOptions;
  application_name?: string;
  connectionTimeoutMillis?: number;
  idleTimeoutMillis?: number;
  statement_timeout?: number;
  lock_timeout?: number;
}

export function buildPostgresPoolConfig(section: PostgresConfigSection): PostgresPoolConfig {
  return {
    host: section.HOST,
    port: section.PORT,
    user: section.USERNAME,
    password: section.PASSWORD,
    database: section.DATABASE,
    max: section.POOL_SIZE,
    ssl: postgresTlsOptions(section),
    ...(section.APPLICATION_NAME === '' ? {} : { application_name: section.APPLICATION_NAME }),
    ...(section.CONNECT_TIMEOUT_MS > 0 ? { connectionTimeoutMillis: section.CONNECT_TIMEOUT_MS } : {}),
    ...(section.IDLE_TIMEOUT_MS > 0 ? { idleTimeoutMillis: section.IDLE_TIMEOUT_MS } : {}),
    ...(section.STATEMENT_TIMEOUT_MS > 0 ? { statement_timeout: section.STATEMENT_TIMEOUT_MS } : {}),
    ...(section.LOCK_TIMEOUT_MS > 0 ? { lock_timeout: section.LOCK_TIMEOUT_MS } : {}),
  };
}
