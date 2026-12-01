import { describe, expect, it } from 'vitest';
import { ConfigError } from '@archinest/core';
import { PersistenceConfigSection, PersistenceDriver, selectPersistenceDriver } from './persistence.section.js';

describe('selectPersistenceDriver', () => {
  it('defaults to Prisma', () => {
    expect(selectPersistenceDriver({})).toBe(PersistenceDriver.Prisma);
  });

  it('reads PERSISTENCE__DRIVER', () => {
    expect(selectPersistenceDriver({ PERSISTENCE__DRIVER: 'typeorm' })).toBe(PersistenceDriver.TypeOrm);
    expect(selectPersistenceDriver({ PERSISTENCE__DRIVER: 'prisma' })).toBe(PersistenceDriver.Prisma);
  });

  it('ignores unrelated sections', () => {
    expect(selectPersistenceDriver({ POSTGRES__HOST: 'db', REDIS__PORT: 'not-a-number' })).toBe(
      PersistenceDriver.Prisma,
    );
  });

  it('rejects an unknown driver', () => {
    expect(() => selectPersistenceDriver({ PERSISTENCE__DRIVER: 'sequelize' })).toThrow(ConfigError);
  });
});

describe('PersistenceConfigSection', () => {
  it('lists the allowed drivers in the validation message', () => {
    const section = new PersistenceConfigSection();
    section.DRIVER = 'mongo';

    expect(section.validate()).toEqual(['PERSISTENCE__DRIVER must be one of prisma, typeorm']);
  });
});
