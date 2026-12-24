import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { BaseConfig, ConfigModule } from '@archinest/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MinioAdapter } from './adapters/minio.adapter.js';
import { MinioModule } from './minio.module.js';
import { MinioPort } from './ports/minio.port.js';

function appConfig(): BaseConfig {
  return BaseConfig.load({ env: { MINIO__ENDPOINT: 'storage.internal:9000' } });
}

async function compile(imports: Parameters<typeof Test.createTestingModule>[0]['imports']) {
  return Test.createTestingModule({ imports: imports ?? [] }).compile();
}

describe('MinioModule', () => {
  beforeEach(() => {
    vi.spyOn(MinioAdapter.prototype, 'connect').mockResolvedValue();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    BaseConfig.clearGlobal();
  });

  it('reads MINIO from the global config as a plain import', async () => {
    const config = BaseConfig.setGlobal(appConfig());
    const moduleRef = await compile([MinioModule]);

    expect(moduleRef.get(MinioPort)).toBe(moduleRef.get(MinioAdapter));
    expect(moduleRef.get(MinioAdapter)).toHaveProperty('config', config.MINIO);
    await moduleRef.close();
  });

  it('reads the config given to ConfigModule.forRoot', async () => {
    const config = appConfig();
    const moduleRef = await compile([ConfigModule.forRoot(config), MinioModule]);

    expect(moduleRef.get(MinioAdapter)).toHaveProperty('config', config.MINIO);
    await moduleRef.close();
  });

  it('takes a config in forRoot and forRootAsync', async () => {
    const config = appConfig();
    for (const module of [
      MinioModule.forRoot({ config: config.MINIO }),
      MinioModule.forRootAsync({ useFactory: () => ({ config: config.MINIO }) }),
    ]) {
      const moduleRef = await compile([module]);
      expect(moduleRef.get(MinioAdapter)).toHaveProperty('config', config.MINIO);
      await moduleRef.close();
    }
  });

  it('uses the double of forTesting without a config', async () => {
    const port = {} as MinioPort;
    const moduleRef = await compile([MinioModule.forTesting({ port })]);

    expect(moduleRef.get(MinioPort)).toBe(port);
    await moduleRef.close();
  });

  it('says how to set the global config when there is none', async () => {
    await expect(compile([MinioModule])).rejects.toThrow('You should set global configs');
  });
});
