import { describe, expect, it } from 'vitest';
import { ConfigurationError, EmailConfigSection, InvalidArgumentError, UnavailableError } from '@archinest/core';
import { EmailAdapter } from './email.adapter.js';
import { EmailConnectionPool } from './connection-pool.js';

function config(): EmailConfigSection {
  const section = new EmailConfigSection();
  section.POOL.SIZE = 1;
  return section;
}

describe('EmailConnectionPool', () => {
  it('returns the slot when connecting raises', async () => {
    const pool = new EmailConnectionPool(config());
    await expect(pool.getConnection()).rejects.toThrow(InvalidArgumentError);
    await expect(pool.getConnection()).rejects.toThrow(InvalidArgumentError);
    expect(pool.idleConnections).toHaveLength(1);
  });

  it('gives up waiting for a slot after the connection timeout', async () => {
    const section = Object.assign(config(), { SMTP_SERVER: '127.0.0.1', SMTP_PORT: 1 });
    section.POOL.CONNECTION_TIMEOUT = 0.05;
    const pool = new EmailConnectionPool(section);
    await pool.getConnection();
    await expect(pool.getConnection()).rejects.toThrow(UnavailableError);
  });

  it('refuses credentials without TLS', () => {
    const section = Object.assign(config(), { USERNAME: 'u', PASSWORD: 'p' });
    section.TLS.MODE = 'none';
    expect(() => new EmailAdapter(section)).toThrow(ConfigurationError);
  });
});
