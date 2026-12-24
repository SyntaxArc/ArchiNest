import { createRequire } from 'node:module';
import { postgresPoolSettings, postgresTlsOptions, withConnectTimeout } from '@archinest/core';
import type { PostgresConfigSection, PostgresPoolSettings, PostgresTlsOptions } from '@archinest/core';

export interface PostgresPoolConfig extends PostgresPoolSettings {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  ssl: false | PostgresTlsOptions;
  application_name?: string;
  Client?: new (...args: any[]) => object;
}

function connectTimeoutClient(seconds: number): new (...args: any[]) => object {
  const { Client } = createRequire(import.meta.url)('pg') as { Client: new (...args: any[]) => object };
  return withConnectTimeout(Client, seconds);
}

export function buildPostgresPoolConfig(section: PostgresConfigSection): PostgresPoolConfig {
  return {
    ...postgresPoolSettings(section),
    host: section.HOST,
    port: section.PORT,
    user: section.USERNAME,
    password: section.PASSWORD,
    database: section.DATABASE,
    ssl: postgresTlsOptions(section),
    ...(section.APPLICATION_NAME === '' ? {} : { application_name: section.APPLICATION_NAME }),
    ...(section.CONNECT_TIMEOUT === undefined ? {} : { Client: connectTimeoutClient(section.CONNECT_TIMEOUT) }),
  };
}
