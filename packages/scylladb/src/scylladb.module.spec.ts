import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { BaseConfig, ConfigModule } from '@archinest/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScyllaDBAdapter } from './adapters/scylladb.adapter.js';
import { ScyllaDBModule } from './scylladb.module.js';
import { ScyllaDBPort } from './ports/scylladb.port.js';

function appConfig(): BaseConfig {
  return BaseConfig.load({ env: { SCYLLADB__CONTACT_POINTS: 'db.internal' } });
}

async function compile(imports: Parameters<typeof Test.createTestingModule>[0]['imports']) {
  return Test.createTestingModule({ imports: imports ?? [] }).compile();
}

describe('ScyllaDBModule', () => {
  beforeEach(() => {
    vi.spyOn(ScyllaDBAdapter.prototype, 'connect').mockResolvedValue();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    BaseConfig.clearGlobal();
  });

  it('reads SCYLLADB from the global config as a plain import', async () => {
    const config = BaseConfig.setGlobal(appConfig());
    const moduleRef = await compile([ScyllaDBModule]);

    expect(moduleRef.get(ScyllaDBPort)).toBe(moduleRef.get(ScyllaDBAdapter));
    expect(moduleRef.get(ScyllaDBAdapter)).toHaveProperty('config', config.SCYLLADB);
    await moduleRef.close();
  });

  it('reads the config given to ConfigModule.forRoot', async () => {
    const config = appConfig();
    const moduleRef = await compile([ConfigModule.forRoot(config), ScyllaDBModule]);

    expect(moduleRef.get(ScyllaDBAdapter)).toHaveProperty('config', config.SCYLLADB);
    await moduleRef.close();
  });

  it('takes a config in forRoot and forRootAsync', async () => {
    const config = appConfig();
    for (const module of [
      ScyllaDBModule.forRoot({ config: config.SCYLLADB }),
      ScyllaDBModule.forRootAsync({ useFactory: () => ({ config: config.SCYLLADB }) }),
    ]) {
      const moduleRef = await compile([module]);
      expect(moduleRef.get(ScyllaDBAdapter)).toHaveProperty('config', config.SCYLLADB);
      await moduleRef.close();
    }
  });

  it('uses the double of forTesting without a config', async () => {
    const port = {} as ScyllaDBPort;
    const moduleRef = await compile([ScyllaDBModule.forTesting({ port })]);

    expect(moduleRef.get(ScyllaDBPort)).toBe(port);
    await moduleRef.close();
  });

  it('says how to set the global config when there is none', async () => {
    await expect(compile([ScyllaDBModule])).rejects.toThrow('You should set global configs');
  });
});
