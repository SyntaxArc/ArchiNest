import { describe, expect, it } from 'vitest';
import { BaseConfig } from '../base.config.js';
import { buildConfig } from '../env-loader.js';
import { PostgresConfigSection } from './postgres.section.js';
import { TypeOrmConfigSection } from './typeorm.section.js';

class AppConfig {
  POSTGRES = new TypeOrmConfigSection();
  customize(): void {}
}

class ExtendedConfig extends BaseConfig {
  override POSTGRES = new TypeOrmConfigSection();
}

describe('TypeOrmConfigSection', () => {
  it('replaces the POSTGRES field of BaseConfig', () => {
    const config = buildConfig(ExtendedConfig, { POSTGRES__DATABASE: 'orders', POSTGRES__SCHEMA: 'billing', APP__NAME: 'svc' });

    expect(config.POSTGRES).toBeInstanceOf(TypeOrmConfigSection);
    expect(config.POSTGRES.DATABASE).toBe('orders');
    expect(config.POSTGRES.SCHEMA).toBe('billing');
    expect(config.APP.NAME).toBe('svc');
  });

  it('extends the core postgres section', () => {
    expect(new TypeOrmConfigSection()).toBeInstanceOf(PostgresConfigSection);
  });

  it('has safe defaults', () => {
    const section = new TypeOrmConfigSection();

    expect(section.validate()).toEqual([]);
    expect(section.SYNCHRONIZE).toBe(false);
    expect(section.MIGRATIONS_RUN).toBe(false);
    expect(section.SSL_MODE).toBe('disable');
    expect(section.SCHEMA).toBe('public');
  });

  it('is filled from SECTION__FIELD variables', () => {
    const config = buildConfig(AppConfig, {
      POSTGRES__HOST: 'db.internal',
      POSTGRES__PORT: '6543',
      POSTGRES__SSL_MODE: 'require',
      POSTGRES__SLOW_QUERY_MS: '250',
      POSTGRES__LOGGING: 'true',
      POSTGRES__COUNT_THRESHOLD: '500',
    });

    expect(config.POSTGRES.HOST).toBe('db.internal');
    expect(config.POSTGRES.PORT).toBe(6543);
    expect(config.POSTGRES.SSL_MODE).toBe('require');
    expect(config.POSTGRES.SLOW_QUERY_MS).toBe(250);
    expect(config.POSTGRES.LOGGING).toBe(true);
    expect(config.POSTGRES.COUNT_THRESHOLD).toBe(500);
  });

  it('rejects an unknown ssl mode', () => {
    expect(() => buildConfig(AppConfig, { POSTGRES__SSL_MODE: 'maybe' })).toThrow(/SSL_MODE/);
  });

  it('requires a client certificate and key together', () => {
    expect(() => buildConfig(AppConfig, { POSTGRES__SSL_CERT: '/tmp/c.pem' })).toThrow(/SSL_CERT and POSTGRES__SSL_KEY/);
  });

  it('keeps the core validation', () => {
    expect(() => buildConfig(AppConfig, { POSTGRES__PORT: '70000' })).toThrow(/PORT/);
  });

  it('rejects negative timeouts and a zero count threshold', () => {
    const section = Object.assign(new TypeOrmConfigSection(), { STATEMENT_TIMEOUT_MS: -1, COUNT_THRESHOLD: 0 });

    expect(section.validate()).toEqual([
      'POSTGRES__STATEMENT_TIMEOUT_MS must be a non-negative integer',
      'POSTGRES__COUNT_THRESHOLD must be a positive integer',
    ]);
  });
});
