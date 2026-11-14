import { readFileSync } from 'node:fs';
import { DataSource } from 'typeorm';
import type { DataSourceOptions } from 'typeorm';
import type { PostgresDataSourceOptions } from 'typeorm/driver/postgres/PostgresDataSourceOptions.js';
import type { TypeOrmConnectionConfig } from './typeorm-config.section.js';

export type PostgresOverrides = Partial<Omit<PostgresDataSourceOptions, 'type'>>;

export interface PostgresSourceInput {
  config: TypeOrmConnectionConfig;
  entities?: PostgresDataSourceOptions['entities'];
  migrations?: PostgresDataSourceOptions['migrations'];
  subscribers?: PostgresDataSourceOptions['subscribers'];
  overrides?: PostgresOverrides;
}

function tlsOptions(config: TypeOrmConnectionConfig): PostgresDataSourceOptions['ssl'] {
  const mode = config.SSL_MODE ?? 'disable';
  if (mode === 'disable') return false;
  const read = (path: string | undefined): Buffer | undefined =>
    path === undefined || path === '' ? undefined : readFileSync(path);
  const ca = read(config.SSL_ROOT_CERT);
  const cert = read(config.SSL_CERT);
  const key = read(config.SSL_KEY);
  return {
    rejectUnauthorized: mode === 'verify-ca' || mode === 'verify-full',
    ...(mode === 'verify-ca' ? { checkServerIdentity: () => undefined } : {}),
    ...(ca === undefined ? {} : { ca }),
    ...(cert === undefined ? {} : { cert }),
    ...(key === undefined ? {} : { key }),
  };
}

function positive(value: number | undefined): number | undefined {
  return value === undefined || value <= 0 ? undefined : value;
}

export function buildPostgresDataSourceOptions(input: PostgresSourceInput): PostgresDataSourceOptions {
  const { config } = input;
  const idle = positive(config.IDLE_TIMEOUT_MS);
  const statement = positive(config.STATEMENT_TIMEOUT_MS);
  const lock = positive(config.LOCK_TIMEOUT_MS);
  const connectTimeout = positive(config.CONNECT_TIMEOUT_MS);
  const slow = positive(config.SLOW_QUERY_MS);
  const applicationName = config.APPLICATION_NAME === '' ? undefined : config.APPLICATION_NAME;
  const extra: Record<string, unknown> = {
    ...(idle === undefined ? {} : { idleTimeoutMillis: idle }),
    ...(statement === undefined ? {} : { statement_timeout: statement }),
    ...(lock === undefined ? {} : { lock_timeout: lock }),
  };
  const base: PostgresDataSourceOptions = {
    type: 'postgres',
    host: config.HOST,
    port: config.PORT,
    username: config.USERNAME,
    password: config.PASSWORD,
    database: config.DATABASE,
    schema: config.SCHEMA ?? 'public',
    poolSize: config.POOL_SIZE,
    ssl: tlsOptions(config),
    uuidExtension: 'pgcrypto',
    logging: config.LOGGING ?? false,
    synchronize: config.SYNCHRONIZE ?? false,
    migrationsRun: config.MIGRATIONS_RUN ?? false,
    migrationsTableName: config.MIGRATIONS_TABLE ?? 'migrations',
    ...(applicationName === undefined ? {} : { applicationName }),
    ...(connectTimeout === undefined ? {} : { connectTimeoutMS: connectTimeout }),
    ...(slow === undefined ? {} : { maxQueryExecutionTime: slow }),
    ...(Object.keys(extra).length === 0 ? {} : { extra }),
    ...(input.entities === undefined ? {} : { entities: input.entities }),
    ...(input.migrations === undefined ? {} : { migrations: input.migrations }),
    ...(input.subscribers === undefined ? {} : { subscribers: input.subscribers }),
  };
  return { ...base, ...input.overrides, type: 'postgres' };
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
