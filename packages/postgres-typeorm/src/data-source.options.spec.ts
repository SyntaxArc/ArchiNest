import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { describe, expect, it } from 'vitest';
import {
  buildPostgresDataSourceOptions,
  createDataSource,
  isDataSource,
  isPostgresSourceInput,
} from './data-source.options.js';
import { TypeOrmConfigSection } from './typeorm-config.section.js';

function config(patch: Partial<TypeOrmConfigSection> = {}): TypeOrmConfigSection {
  return Object.assign(new TypeOrmConfigSection(), { HOST: 'db', PASSWORD: 'pw', DATABASE: 'orders' }, patch);
}

describe('buildPostgresDataSourceOptions', () => {
  it('maps the postgres section onto TypeORM options', () => {
    const options = buildPostgresDataSourceOptions({ config: config({ POOL_SIZE: 4, PORT: 5433 }) });

    expect(options).toMatchObject({
      type: 'postgres',
      host: 'db',
      port: 5433,
      username: 'postgres',
      password: 'pw',
      database: 'orders',
      schema: 'public',
      poolSize: 4,
      ssl: false,
      uuidExtension: 'pgcrypto',
      synchronize: false,
      migrationsRun: false,
      migrationsTableName: 'migrations',
      logging: false,
    });
    expect(options.extra).toBeUndefined();
    expect(options.applicationName).toBeUndefined();
  });

  it('accepts a plain core PostgresConfigSection', () => {
    const options = buildPostgresDataSourceOptions({ config: new PostgresConfigSectionLike() });

    expect(options.host).toBe('localhost');
    expect(options.ssl).toBe(false);
  });

  it('turns timeouts and pool settings into driver options', () => {
    const options = buildPostgresDataSourceOptions({
      config: config({
        STATEMENT_TIMEOUT_MS: 5000,
        LOCK_TIMEOUT_MS: 1000,
        IDLE_TIMEOUT_MS: 30000,
        CONNECT_TIMEOUT_MS: 2000,
        SLOW_QUERY_MS: 300,
        APPLICATION_NAME: 'billing',
      }),
    });

    expect(options.extra).toEqual({ idleTimeoutMillis: 30000, statement_timeout: 5000, lock_timeout: 1000 });
    expect(options.connectTimeoutMS).toBe(2000);
    expect(options.maxQueryExecutionTime).toBe(300);
    expect(options.applicationName).toBe('billing');
  });

  it('maps ssl modes', () => {
    expect(buildPostgresDataSourceOptions({ config: config({ SSL_MODE: 'require' }) }).ssl).toEqual({
      rejectUnauthorized: false,
    });
    expect(buildPostgresDataSourceOptions({ config: config({ SSL_MODE: 'verify-full' }) }).ssl).toEqual({
      rejectUnauthorized: true,
    });
    const verifyCa = buildPostgresDataSourceOptions({ config: config({ SSL_MODE: 'verify-ca' }) }).ssl as {
      rejectUnauthorized: boolean;
      checkServerIdentity: () => undefined;
    };
    expect(verifyCa.rejectUnauthorized).toBe(true);
    expect(verifyCa.checkServerIdentity()).toBeUndefined();
  });

  it('reads certificate files for tls', () => {
    const directory = mkdtempSync(join(tmpdir(), 'archinest-tls-'));
    const ca = join(directory, 'ca.pem');
    writeFileSync(ca, 'CA');

    const options = buildPostgresDataSourceOptions({ config: config({ SSL_MODE: 'verify-full', SSL_ROOT_CERT: ca }) });

    expect((options.ssl as { ca: Buffer }).ca.toString()).toBe('CA');
  });

  it('adds entities, migrations and subscribers', () => {
    class Thing {}
    const options = buildPostgresDataSourceOptions({
      config: config(),
      entities: [Thing],
      migrations: ['dist/migrations/*.js'],
      subscribers: [],
    });

    expect(options.entities).toEqual([Thing]);
    expect(options.migrations).toEqual(['dist/migrations/*.js']);
    expect(options.subscribers).toEqual([]);
  });

  it('lets overrides win but never change the driver type', () => {
    const options = buildPostgresDataSourceOptions({
      config: config(),
      overrides: { poolSize: 99, logging: true, type: 'mysql' } as never,
    });

    expect(options.poolSize).toBe(99);
    expect(options.logging).toBe(true);
    expect(options.type).toBe('postgres');
  });
});

class PostgresConfigSectionLike {
  HOST = 'localhost';
  PORT = 5432;
  USERNAME = 'postgres';
  PASSWORD = '';
  DATABASE = 'app';
  POOL_SIZE = 10;
}

describe('createDataSource', () => {
  it('builds from a config input', () => {
    const dataSource = createDataSource({ config: config() });

    expect(dataSource).toBeInstanceOf(DataSource);
    expect(dataSource.options.type).toBe('postgres');
    expect(dataSource.isInitialized).toBe(false);
  });

  it('builds from raw options of any driver', () => {
    const dataSource = createDataSource({ type: 'postgres', url: 'postgres://u:p@h/d', schema: 'x' });

    expect(dataSource.options).toMatchObject({ type: 'postgres', schema: 'x' });
  });

  it('returns an existing data source untouched', () => {
    const existing = new DataSource({ type: 'postgres' });

    expect(createDataSource(existing)).toBe(existing);
  });

  it('recognises data sources and config inputs', () => {
    expect(isDataSource(new DataSource({ type: 'postgres' }))).toBe(true);
    expect(isDataSource({})).toBe(false);
    expect(isDataSource(null)).toBe(false);
    expect(isPostgresSourceInput({ config: config() })).toBe(true);
    expect(isPostgresSourceInput({ type: 'postgres' })).toBe(false);
  });
});
