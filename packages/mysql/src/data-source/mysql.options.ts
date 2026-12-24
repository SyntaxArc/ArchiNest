import { readFileSync } from 'node:fs';
import type { MySQLConfigSection } from '@archinest/core';
import type { DataSourceOptions } from 'typeorm';
import type { MysqlDataSourceOptions } from 'typeorm/driver/mysql/MysqlDataSourceOptions.js';
import { mysql2Driver } from '../internal/mysql2.driver.js';

export type MySQLOverrides = Partial<Omit<MysqlDataSourceOptions, 'type'>>;

export interface MySQLSourceInput {
  config: MySQLConfigSection;
  entities?: MysqlDataSourceOptions['entities'];
  migrations?: MysqlDataSourceOptions['migrations'];
  subscribers?: MysqlDataSourceOptions['subscribers'];
  overrides?: MySQLOverrides;
}

export interface MySQLTlsOptions {
  rejectUnauthorized: boolean;
  verifyIdentity?: boolean;
  ca?: string;
  cert?: string;
  key?: string;
}

function pem(path: string): string {
  return readFileSync(path, 'utf8');
}

export function mysqlTlsOptions(config: MySQLConfigSection): MySQLTlsOptions | undefined {
  if (config.SSL_MODE === '') return undefined;
  return {
    rejectUnauthorized: config.SSL_MODE !== 'required',
    ...(config.SSL_MODE === 'verify_identity' ? { verifyIdentity: true } : {}),
    ...(config.SSL_CA === '' ? {} : { ca: pem(config.SSL_CA) }),
    ...(config.SSL_CERT === '' ? {} : { cert: pem(config.SSL_CERT), key: pem(config.SSL_KEY) }),
  };
}

export function mysqlIsolationStatement(isolation: string): string {
  const level = isolation.toUpperCase().replaceAll('_', ' ').replaceAll('-', ' ').trim();
  return `SET SESSION TRANSACTION ISOLATION LEVEL ${level}`;
}

const ISOLATION_LEVELS: ReadonlySet<string> = new Set([
  'READ UNCOMMITTED',
  'READ COMMITTED',
  'REPEATABLE READ',
  'SERIALIZABLE',
]);

export function mysqlSessionStatements(config: MySQLConfigSection): string[] {
  const statements = ["SET SESSION time_zone = '+00:00'"];
  const isolation = mysqlIsolationStatement(config.ISOLATION_LEVEL);
  if (ISOLATION_LEVELS.has(isolation.slice(isolation.indexOf('LEVEL ') + 6))) statements.push(isolation);
  if (config.STATEMENT_TIMEOUT_MS !== undefined && config.STATEMENT_TIMEOUT_MS > 0) {
    statements.push(`SET SESSION max_execution_time = ${config.STATEMENT_TIMEOUT_MS}`);
  }
  if (config.LOCK_WAIT_TIMEOUT_SECONDS !== undefined) {
    statements.push(`SET SESSION innodb_lock_wait_timeout = ${config.LOCK_WAIT_TIMEOUT_SECONDS}`);
  }
  return statements;
}

function poolExtra({ POOL }: MySQLConfigSection): Record<string, number> {
  return {
    maxIdle: POOL.SIZE,
    ...(POOL.RECYCLE_SECONDS > 0 ? { idleTimeout: POOL.RECYCLE_SECONDS * 1000 } : {}),
  };
}

export function buildMySQLDataSourceOptions(
  input: MySQLSourceInput,
  statements: readonly string[] = mysqlSessionStatements(input.config),
): DataSourceOptions {
  const { config } = input;
  const tls = mysqlTlsOptions(config);
  return {
    host: config.HOST,
    port: config.PORT,
    username: config.USERNAME,
    password: config.PASSWORD,
    database: config.DATABASE,
    poolSize: config.POOL.SIZE + config.POOL.MAX_OVERFLOW,
    timezone: 'Z',
    synchronize: config.SYNCHRONIZE,
    migrationsRun: config.MIGRATIONS_RUN,
    migrationsTableName: config.MIGRATIONS_TABLE,
    logging: config.ECHO,
    ...(config.CONNECT_TIMEOUT === undefined ? {} : { connectTimeout: config.CONNECT_TIMEOUT * 1000 }),
    ...(tls === undefined ? {} : { ssl: tls }),
    ...(input.entities === undefined ? {} : { entities: input.entities }),
    ...(input.migrations === undefined ? {} : { migrations: input.migrations }),
    ...(input.subscribers === undefined ? {} : { subscribers: input.subscribers }),
    ...input.overrides,
    extra: { ...poolExtra(config), ...(input.overrides?.extra as Record<string, unknown> | undefined) },
    type: 'mysql',
    driver: mysql2Driver(statements, config.POOL.TIMEOUT * 1000),
  };
}
