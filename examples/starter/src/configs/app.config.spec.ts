import { describe, expect, it } from 'vitest';
import { ConfigError } from '@archinest/core';
import { AppConfig } from './app.config.js';
import { PersistenceDriver } from './persistence.section.js';

describe('AppConfig', () => {
  it('names the service everywhere', () => {
    const config = AppConfig.load({ env: {} });

    expect(config.HTTP.PROJECT_NAME).toBe('archinest-starter');
    expect(config.OTEL.SERVICE_NAME).toBe('archinest-starter');
  });

  it('uses Prisma unless PERSISTENCE__DRIVER says otherwise', () => {
    expect(AppConfig.load({ env: {} }).PERSISTENCE.DRIVER).toBe(PersistenceDriver.Prisma);
    expect(AppConfig.load({ env: { PERSISTENCE__DRIVER: 'typeorm' } }).PERSISTENCE.DRIVER).toBe(PersistenceDriver.TypeOrm);
  });

  it('rejects an unknown driver and names the allowed ones', () => {
    const load = () => AppConfig.load({ env: { PERSISTENCE__DRIVER: 'mongo' } });

    expect(load).toThrow(ConfigError);
    expect(load).toThrow('PERSISTENCE__DRIVER must be one of prisma, typeorm');
  });
});
