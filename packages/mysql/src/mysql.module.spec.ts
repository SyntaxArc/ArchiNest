import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MySQLConfigSection } from '@archinest/core';
import type { Pool } from 'mysql2';
import { describe, expect, it, vi } from 'vitest';
import { buildMySQLDataSourceOptions, mysqlSessionStatements, mysqlTlsOptions } from './data-source/mysql.options.js';
import { sessionPool } from './internal/mysql2.driver.js';
import { toTypeOrmOptions } from './mysql.module.js';

function config(overrides: Partial<MySQLConfigSection> = {}): MySQLConfigSection {
  return Object.assign(new MySQLConfigSection(), overrides);
}

describe('MySQL data source options', () => {
  it('maps the configuration', () => {
    const options = buildMySQLDataSourceOptions({ config: config({ HOST: 'db', CONNECT_TIMEOUT_MS: 2000 }) });

    expect(options).toMatchObject({ type: 'mysql', host: 'db', port: 3306, timezone: 'Z', connectTimeout: 2000 });
    expect(options).not.toHaveProperty('ssl');
  });

  it('sets the session variables that are configured', () => {
    expect(mysqlSessionStatements(config())).toEqual([
      "SET SESSION time_zone = '+00:00'",
      'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ',
    ]);
    expect(
      mysqlSessionStatements(
        config({ ISOLATION_LEVEL: 'read_committed', STATEMENT_TIMEOUT_MS: 3000, LOCK_WAIT_TIMEOUT_SECONDS: 4 }),
      ),
    ).toEqual([
      "SET SESSION time_zone = '+00:00'",
      'SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED',
      'SET SESSION max_execution_time = 3000',
      'SET SESSION innodb_lock_wait_timeout = 4',
    ]);
  });

  it('ignores an isolation level it does not know', () => {
    expect(mysqlSessionStatements(config({ ISOLATION_LEVEL: 'READ COMMITTED; DROP TABLE x' }))).toHaveLength(1);
  });

  it('builds TLS options for each mode', () => {
    const directory = mkdtempSync(join(tmpdir(), 'archinest-mysql-'));
    const ca = join(directory, 'ca.pem');
    writeFileSync(ca, 'certificate');

    expect(mysqlTlsOptions(config())).toBeUndefined();
    expect(mysqlTlsOptions(config({ SSL_MODE: 'required' }))).toEqual({ rejectUnauthorized: false });
    expect(mysqlTlsOptions(config({ SSL_MODE: 'verify_ca', SSL_CA: ca }))).toEqual({ rejectUnauthorized: true, ca: 'certificate' });
    expect(mysqlTlsOptions(config({ SSL_MODE: 'verify_identity' }))).toEqual({ rejectUnauthorized: true, verifyIdentity: true });
    rmSync(directory, { recursive: true });
  });

  it('passes the configured count threshold to TypeORM', () => {
    expect(toTypeOrmOptions({ config: config({ COUNT_THRESHOLD: 5 }) })).toMatchObject({ countThreshold: 5 });
  });
});

describe('session pool', () => {
  function fake(failure: Error | null) {
    const query = vi.fn((_sql: string, done: (error: Error | null) => void) => done(failure));
    const connection = {
      query,
      destroy: vi.fn(),
    };
    let listener: ((value: unknown) => void) | undefined;
    const pool = { on: vi.fn((_event: string, handler: (value: unknown) => void) => (listener = handler)) };
    return { query, connection, pool: pool as unknown as Pool, connect: () => listener?.(connection) };
  }

  it('runs the statements on every new connection', () => {
    const { query, connection, pool, connect } = fake(null);
    sessionPool(pool, ['SET a = 1', 'SET b = 2']);

    connect();

    expect(query.mock.calls.map(([sql]) => sql)).toEqual(['SET a = 1', 'SET b = 2']);
    expect(connection.destroy).not.toHaveBeenCalled();
  });

  it('drops a connection whose session cannot be set', () => {
    const { connection, pool, connect } = fake(new Error('denied'));
    sessionPool(pool, ['SET a = 1']);

    connect();

    expect(connection.destroy).toHaveBeenCalled();
  });
});
