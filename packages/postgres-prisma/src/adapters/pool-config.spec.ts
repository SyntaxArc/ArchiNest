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
      max: 10,
      ssl: false,
    });
  });

  it('turns the timeouts into driver options', () => {
    const config = buildPostgresPoolConfig(
      section({ STATEMENT_TIMEOUT_MS: 5000, LOCK_TIMEOUT_MS: 1500, CONNECT_TIMEOUT_MS: 2000, APPLICATION_NAME: 'api' }),
    );

    expect(config).toMatchObject({
      statement_timeout: 5000,
      lock_timeout: 1500,
      connectionTimeoutMillis: 2000,
      application_name: 'api',
    });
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
