import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { BaseConfig, ConfigModule } from '@archinest/core';
import { afterEach, describe, expect, it } from 'vitest';
import { ElasticsearchAdapter } from './adapters/elasticsearch.adapter.js';
import { ElasticsearchModule } from './elasticsearch.module.js';
import { ElasticsearchPort } from './ports/elasticsearch.port.js';

function appConfig(): BaseConfig {
  return BaseConfig.load({ env: { ELASTIC__HOSTS: 'http://search.internal:9200' } });
}

async function compile(imports: Parameters<typeof Test.createTestingModule>[0]['imports']) {
  return Test.createTestingModule({ imports: imports ?? [] }).compile();
}

describe('ElasticsearchModule', () => {
  afterEach(() => {
    BaseConfig.clearGlobal();
  });

  it('reads ELASTIC from the global config as a plain import', async () => {
    const config = BaseConfig.setGlobal(appConfig());
    const moduleRef = await compile([ElasticsearchModule]);

    expect(moduleRef.get(ElasticsearchPort)).toBe(moduleRef.get(ElasticsearchAdapter));
    expect(moduleRef.get(ElasticsearchAdapter).client.connectionPool.connections[0]?.url.host).toBe(new URL(config.ELASTIC.HOSTS[0] as string).host);
    await moduleRef.close();
  });

  it('reads the config given to ConfigModule.forRoot', async () => {
    const config = appConfig();
    const moduleRef = await compile([ConfigModule.forRoot(config), ElasticsearchModule]);

    expect(moduleRef.get(ElasticsearchAdapter).client.connectionPool.connections[0]?.url.host).toBe(new URL(config.ELASTIC.HOSTS[0] as string).host);
    await moduleRef.close();
  });

  it('takes a config in forRoot and forRootAsync', async () => {
    const config = appConfig();
    for (const module of [
      ElasticsearchModule.forRoot({ config: config.ELASTIC }),
      ElasticsearchModule.forRootAsync({ useFactory: () => ({ config: config.ELASTIC }) }),
    ]) {
      const moduleRef = await compile([module]);
      expect(moduleRef.get(ElasticsearchAdapter).client.connectionPool.connections[0]?.url.host).toBe(new URL(config.ELASTIC.HOSTS[0] as string).host);
      await moduleRef.close();
    }
  });

  it('uses the double of forTesting without a config', async () => {
    const port = {} as ElasticsearchPort;
    const moduleRef = await compile([ElasticsearchModule.forTesting({ port })]);

    expect(moduleRef.get(ElasticsearchPort)).toBe(port);
    await moduleRef.close();
  });

  it('says how to set the global config when there is none', async () => {
    await expect(compile([ElasticsearchModule])).rejects.toThrow('You should set global configs');
  });
});
