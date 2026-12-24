import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { BaseConfig, ConfigModule } from '@archinest/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VaultAdapter } from './adapters/vault.adapter.js';
import { VaultModule } from './vault.module.js';
import { VaultPort } from './ports/vault.port.js';

function appConfig(): BaseConfig {
  return BaseConfig.load({ env: { VAULT__ADDR: 'http://vault.internal:8200', VAULT__TOKEN: 't' } });
}

async function compile(imports: Parameters<typeof Test.createTestingModule>[0]['imports']) {
  return Test.createTestingModule({ imports: imports ?? [] }).compile();
}

describe('VaultModule', () => {
  beforeEach(() => {
    vi.spyOn(VaultAdapter.prototype, 'connect').mockResolvedValue();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    BaseConfig.clearGlobal();
  });

  it('reads VAULT from the global config as a plain import', async () => {
    const config = BaseConfig.setGlobal(appConfig());
    const moduleRef = await compile([VaultModule]);

    expect(moduleRef.get(VaultPort)).toBe(moduleRef.get(VaultAdapter));
    expect(moduleRef.get(VaultAdapter)).toHaveProperty('config', config.VAULT);
    await moduleRef.close();
  });

  it('reads the config given to ConfigModule.forRoot', async () => {
    const config = appConfig();
    const moduleRef = await compile([ConfigModule.forRoot(config), VaultModule]);

    expect(moduleRef.get(VaultAdapter)).toHaveProperty('config', config.VAULT);
    await moduleRef.close();
  });

  it('takes a config in forRoot and forRootAsync', async () => {
    const config = appConfig();
    for (const module of [
      VaultModule.forRoot({ config: config.VAULT }),
      VaultModule.forRootAsync({ useFactory: () => ({ config: config.VAULT }) }),
    ]) {
      const moduleRef = await compile([module]);
      expect(moduleRef.get(VaultAdapter)).toHaveProperty('config', config.VAULT);
      await moduleRef.close();
    }
  });

  it('uses the double of forTesting without a config', async () => {
    const port = {} as VaultPort;
    const moduleRef = await compile([VaultModule.forTesting({ port })]);

    expect(moduleRef.get(VaultPort)).toBe(port);
    await moduleRef.close();
  });

  it('says how to set the global config when there is none', async () => {
    await expect(compile([VaultModule])).rejects.toThrow('You should set global configs');
  });
});
