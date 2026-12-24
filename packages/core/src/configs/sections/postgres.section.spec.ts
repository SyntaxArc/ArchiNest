import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { BaseConfig } from '../base.config.js';
import { PostgresConfigSection } from './postgres.section.js';

const load = (env: Record<string, string>): PostgresConfigSection => BaseConfig.load({ env }).POSTGRES;

describe('PostgresConfigSection', () => {
  it('has safe defaults', () => {
    const section = new PostgresConfigSection();

    expect(section.validate()).toEqual([]);
    expect(section).toMatchObject({ SYNCHRONIZE: false, MIGRATIONS_RUN: false, SSL_MODE: 'disable', SCHEMA: 'public' });
    expect(section.ISOLATION_LEVEL).toBe('REPEATABLE READ');
    expect(section.POOL).toMatchObject({ SIZE: 20, MAX_OVERFLOW: 1, TIMEOUT: 30, RECYCLE_SECONDS: 600 });
  });

  it('is filled from POSTGRES__ variables', () => {
    const section = load({
      POSTGRES__HOST: 'db.internal',
      POSTGRES__PORT: '6543',
      POSTGRES__SSL_MODE: 'require',
      POSTGRES__SLOW_QUERY_MS: '250',
      POSTGRES__ECHO: 'true',
      POSTGRES__COUNT_THRESHOLD: '500',
      POSTGRES__POOL__SIZE: '5',
    });

    expect(section).toMatchObject({ HOST: 'db.internal', PORT: 6543, SSL_MODE: 'require', SLOW_QUERY_MS: 250, ECHO: true });
    expect(section.COUNT_THRESHOLD).toBe(500);
    expect(section.POOL.SIZE).toBe(5);
  });

  it('rejects invalid values', () => {
    expect(() => load({ POSTGRES__SSL_MODE: 'maybe' })).toThrow(/POSTGRES__SSL_MODE/);
    expect(() => load({ POSTGRES__SSL_CERT: '/tmp/c.pem' })).toThrow(/POSTGRES__SSL_CERT and POSTGRES__SSL_KEY/);
    expect(() => load({ POSTGRES__PORT: '70000' })).toThrow(/POSTGRES__PORT/);
    expect(() => load({ POSTGRES__STATEMENT_TIMEOUT_MS: '-1' })).toThrow(/POSTGRES__STATEMENT_TIMEOUT_MS/);
    expect(() => load({ POSTGRES__ISOLATION_LEVEL: 'SNAPSHOT' })).toThrow(/POSTGRES__ISOLATION_LEVEL/);
    expect(() => load({ POSTGRES__SCHEMA: '', POSTGRES__POSTGRES_DSN: 'not a url' })).toThrow(/POSTGRES_DSN must be a connection URL/);
  });
});

describe('POSTGRES_DSN', () => {
  it('fills the connection fields and the TLS options', () => {
    const section = load({
      POSTGRES__POSTGRES_DSN:
        'postgresql+psycopg://app%40team:p%2Fss@db.internal:6543/orders?sslmode=verify-full&sslrootcert=/ca.pem&connect_timeout=7',
    });

    expect(section).toMatchObject({ HOST: 'db.internal', PORT: 6543, USERNAME: 'app@team', DATABASE: 'orders' });
    expect(section.PASSWORD).toBe('p/ss');
    expect(section).toMatchObject({ SSL_MODE: 'verify-full', SSL_ROOT_CERT: '/ca.pem' });
    expect(section.CONNECT_TIMEOUT).toBe(7);
  });

  it('gives way to a field that is set on its own', () => {
    const section = load({ POSTGRES__POSTGRES_DSN: 'postgres://a:b@dsn-host/orders', POSTGRES__HOST: 'explicit' });

    expect(section).toMatchObject({ HOST: 'explicit', DATABASE: 'orders', PORT: 5432 });
  });

  it('is not printed', () => {
    const section = load({ POSTGRES__POSTGRES_DSN: 'postgres://a:hidden@h/orders' });

    expect(`${JSON.stringify(section)}${inspect(section)}`).not.toContain('hidden');
  });
});
