import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PostgresConfigSection } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { buildPostgresPoolConfig } from './pool-config.js';

function section(patch: Partial<PostgresConfigSection> = {}): PostgresConfigSection {
  return Object.assign(new PostgresConfigSection(), patch);
}

describe('buildPostgresPoolConfig', () => {
  it('sends no optional setting by default and no TLS', () => {
    expect(buildPostgresPoolConfig(section({ PASSWORD: 'pw' }))).toEqual({
      host: 'localhost',
      port: 5432,
      user: 'postgres',
      password: 'pw',
      database: 'app',
      max: 21,
      connectionTimeoutMillis: 30000,
      maxLifetimeSeconds: 600,
      ssl: false,
    });
  });

  it('turns the timeouts into driver options', () => {
    const config = buildPostgresPoolConfig(
      section({ STATEMENT_TIMEOUT_MS: 5000, LOCK_TIMEOUT_MS: 1500, IDLE_TIMEOUT_MS: 2000, APPLICATION_NAME: 'api' }),
    );

    expect(config).toMatchObject({
      statement_timeout: 5000,
      lock_timeout: 1500,
      idleTimeoutMillis: 2000,
      application_name: 'api',
    });
  });

  it('gives connections their own timeout without changing the wait for the pool', () => {
    const config = buildPostgresPoolConfig(section({ CONNECT_TIMEOUT: 2 }));
    const client = new (config.Client as new (options: object) => { _connectionTimeoutMillis: number; host: string })(config);

    expect(client._connectionTimeoutMillis).toBe(2000);
    expect(client.host).toBe('localhost');
    expect(config.connectionTimeoutMillis).toBe(30000);
  });

  it('verifies the certificate for verify-full only with the given files', () => {
    const directory = mkdtempSync(join(tmpdir(), 'archinest-pool-'));
    const path = join(directory, 'ca.pem');
    writeFileSync(path, 'ca');
    try {
      const config = buildPostgresPoolConfig(section({ SSL_MODE: 'verify-full', SSL_ROOT_CERT: path }));

      expect(config.ssl).toEqual({ rejectUnauthorized: true, ca: Buffer.from('ca') });
      expect(buildPostgresPoolConfig(section({ SSL_MODE: 'require' })).ssl).toEqual({ rejectUnauthorized: false });
    } finally {
      rmSync(directory, { recursive: true });
    }
  });
});
