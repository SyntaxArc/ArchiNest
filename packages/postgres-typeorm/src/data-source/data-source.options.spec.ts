import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PostgresConfigSection } from '@archinest/core';
import { DataSource } from 'typeorm';
import { describe, expect, it } from 'vitest';
import {
  buildPostgresDataSourceOptions,
  createDataSource,
  isDataSource,
  isPostgresSourceInput,
} from './data-source.options.js';

function config(patch: Partial<PostgresConfigSection> = {}): PostgresConfigSection {
  return Object.assign(new PostgresConfigSection(), { HOST: 'db', PASSWORD: 'pw', DATABASE: 'orders' }, patch);
}

describe('buildPostgresDataSourceOptions', () => {
  it('maps the postgres section onto TypeORM options', () => {
    const options = buildPostgresDataSourceOptions({ config: config({ POOL: { SIZE: 4, MAX_OVERFLOW: 2, TIMEOUT: 5, RECYCLE_SECONDS: 60 }, PORT: 5433 }) });

    expect(options).toMatchObject({
      type: 'postgres',
      host: 'db',
      port: 5433,
      username: 'postgres',
      password: 'pw',
      database: 'orders',
      schema: 'public',
      poolSize: 6,
      isolationLevel: 'REPEATABLE READ',
      ssl: false,
      uuidExtension: 'pgcrypto',
      synchronize: false,
      migrationsRun: false,
      migrationsTableName: 'migrations',
      logging: false,
    });
    expect(options.extra).toEqual({ connectionTimeoutMillis: 5000, maxLifetimeSeconds: 60 });
    expect(options.applicationName).toBeUndefined();
  });

  it('runs without an isolation level when the section has none', () => {
    expect(buildPostgresDataSourceOptions({ config: config({ ISOLATION_LEVEL: '' }) }).isolationLevel).toBeUndefined();
  });

  it('turns timeouts and pool settings into driver options', () => {
    const options = buildPostgresDataSourceOptions({
      config: config({
        STATEMENT_TIMEOUT_MS: 5000,
        LOCK_TIMEOUT_MS: 1000,
        IDLE_TIMEOUT_MS: 30000,
        CONNECT_TIMEOUT: 2,
        SLOW_QUERY_MS: 300,
        APPLICATION_NAME: 'billing',
        ECHO: true,
      }),
    });

    expect(options.extra).toMatchObject({
      connectionTimeoutMillis: 30000,
      maxLifetimeSeconds: 600,
      idleTimeoutMillis: 30000,
      statement_timeout: 5000,
      lock_timeout: 1000,
    });
    expect((options.extra as { Client: unknown }).Client).toBeTypeOf('function');
    expect(options.poolSize).toBe(21);
    expect(options.logging).toBe(true);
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
