import { createRequire } from 'node:module';
import { normalizeIsolationLevel, postgresPoolSettings, postgresTlsOptions, withConnectTimeout } from '@archinest/core';
import type { PostgresConfigSection } from '@archinest/core';
import { DataSource } from 'typeorm';
import type { DataSourceOptions } from 'typeorm';
import type { PostgresDataSourceOptions } from 'typeorm/driver/postgres/PostgresDataSourceOptions.js';

export type PostgresOverrides = Partial<Omit<PostgresDataSourceOptions, 'type'>>;

export interface PostgresSourceInput {
  config: PostgresConfigSection;
  entities?: PostgresDataSourceOptions['entities'];
  migrations?: PostgresDataSourceOptions['migrations'];
  subscribers?: PostgresDataSourceOptions['subscribers'];
  overrides?: PostgresOverrides;
}

function connectTimeoutClient(seconds: number): object {
  const { Client } = createRequire(import.meta.url)('pg') as { Client: new (...args: any[]) => object };
  return withConnectTimeout(Client, seconds);
}

function poolExtra(config: PostgresConfigSection): Record<string, unknown> {
  const { max: _max, ...settings } = postgresPoolSettings(config);
  return {
    ...settings,
    ...(config.CONNECT_TIMEOUT === undefined ? {} : { Client: connectTimeoutClient(config.CONNECT_TIMEOUT) }),
  };
}

export function buildPostgresDataSourceOptions(input: PostgresSourceInput): PostgresDataSourceOptions {
  const { config } = input;
  const isolationLevel = normalizeIsolationLevel(config.ISOLATION_LEVEL);
  const base: PostgresDataSourceOptions = {
    type: 'postgres',
    host: config.HOST,
    port: config.PORT,
    username: config.USERNAME,
    password: config.PASSWORD,
    database: config.DATABASE,
    schema: config.SCHEMA,
    poolSize: postgresPoolSettings(config).max,
    ssl: postgresTlsOptions(config),
    uuidExtension: 'pgcrypto',
    logging: config.ECHO,
    synchronize: config.SYNCHRONIZE,
    migrationsRun: config.MIGRATIONS_RUN,
    migrationsTableName: config.MIGRATIONS_TABLE,
    ...(isolationLevel === undefined ? {} : { isolationLevel }),
    ...(config.APPLICATION_NAME === '' ? {} : { applicationName: config.APPLICATION_NAME }),
    ...(config.SLOW_QUERY_MS > 0 ? { maxQueryExecutionTime: config.SLOW_QUERY_MS } : {}),
    ...(input.entities === undefined ? {} : { entities: input.entities }),
    ...(input.migrations === undefined ? {} : { migrations: input.migrations }),
    ...(input.subscribers === undefined ? {} : { subscribers: input.subscribers }),
  };
  const extra = { ...poolExtra(config), ...(input.overrides?.extra as Record<string, unknown> | undefined) };
  return { ...base, ...input.overrides, extra, type: 'postgres' };
}

export function isDataSource(value: unknown): value is DataSource {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as DataSource).initialize === 'function' &&
    typeof (value as DataSource).destroy === 'function'
  );
}

export function isPostgresSourceInput(value: unknown): value is PostgresSourceInput {
  return typeof value === 'object' && value !== null && 'config' in value;
}

export function createDataSource(source: PostgresSourceInput | DataSourceOptions | DataSource): DataSource {
  if (isDataSource(source)) return source;
  if (isPostgresSourceInput(source)) return new DataSource(buildPostgresDataSourceOptions(source));
  return new DataSource(source);
}
