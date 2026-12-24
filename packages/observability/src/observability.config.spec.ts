import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { ModuleMetadata } from '@nestjs/common';
import { BaseConfig, ConfigModule, OtelConfigSection } from '@archinest/core';
import { afterEach, describe, expect, it } from 'vitest';
import { ObservabilityModule } from './observability.module.js';
import { ObservabilityService } from './nest/observability.service.js';

function appConfig(serviceName: string): BaseConfig {
  return BaseConfig.load({ env: { APP_NAME: serviceName, ENVIRONMENT: 'BETA' } });
}

async function serviceName(imports: NonNullable<ModuleMetadata['imports']>): Promise<string> {
  const moduleRef = await Test.createTestingModule({ imports }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  const { name } = app.get(ObservabilityService).status().service;
  await app.close();
  return name;
}

afterEach(() => {
  BaseConfig.clearGlobal();
});

describe('ObservabilityModule configuration', () => {
  it('reads the global config when imported as it is', async () => {
    BaseConfig.setGlobal(appConfig('from-global'));

    await expect(serviceName([ObservabilityModule])).resolves.toBe('from-global');
  });

  it('reads the config that ConfigModule provides', async () => {
    await expect(serviceName([ConfigModule.forRoot(appConfig('from-module')), ObservabilityModule])).resolves.toBe('from-module');
  });

  it('prefers the section given to forRoot and forRootAsync', async () => {
    BaseConfig.setGlobal(appConfig('from-global'));
    const config = Object.assign(new OtelConfigSection(), { SERVICE_NAME: 'own' });

    await expect(serviceName([ObservabilityModule.forRoot({ config })])).resolves.toBe('own');
    await expect(serviceName([ObservabilityModule.forRootAsync({ useFactory: () => ({ config }) })])).resolves.toBe('own');
    await expect(serviceName([ObservabilityModule.forRoot()])).resolves.toBe('from-global');
  });

  it('fails clearly without a global config', async () => {
    await expect(Test.createTestingModule({ imports: [ObservabilityModule] }).compile()).rejects.toThrow(/BaseConfig\.setGlobal/);
  });
});
