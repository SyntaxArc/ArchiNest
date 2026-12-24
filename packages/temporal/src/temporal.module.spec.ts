import 'reflect-metadata';
import type { ModuleMetadata } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { BaseConfig, ConfigModule, TemporalConfigSection } from '@archinest/core';
import { afterEach, describe, expect, it } from 'vitest';
import { TemporalAdapter } from './adapters/temporal.adapter.js';
import { TemporalWorkerManager } from './adapters/worker-manager.adapter.js';
import { TemporalPort } from './ports/temporal.port.js';
import { WorkerPort } from './ports/worker.port.js';
import { TemporalModule } from './temporal.module.js';

function appConfig(queue: string): BaseConfig {
  return BaseConfig.load({ env: { TEMPORAL__TASK_QUEUE: queue } });
}

async function queuesOf(imports: NonNullable<ModuleMetadata['imports']>): Promise<string[]> {
  const moduleRef = await Test.createTestingModule({ imports }).compile();
  const queues = [moduleRef.get(TemporalAdapter).config.TASK_QUEUE, moduleRef.get(TemporalWorkerManager).config.TASK_QUEUE];
  expect(moduleRef.get(TemporalPort)).toBe(moduleRef.get(TemporalAdapter));
  expect(moduleRef.get(WorkerPort)).toBe(moduleRef.get(TemporalWorkerManager));
  await moduleRef.close();
  return queues;
}

afterEach(() => {
  BaseConfig.clearGlobal();
});

describe('TemporalModule configuration', () => {
  it('reads the global config when imported as it is', async () => {
    BaseConfig.setGlobal(appConfig('from-global'));

    await expect(queuesOf([TemporalModule])).resolves.toEqual(['from-global', 'from-global']);
    expect(new TemporalAdapter().config.TASK_QUEUE).toBe('from-global');
    expect(new TemporalWorkerManager().config.TASK_QUEUE).toBe('from-global');
  });

  it('reads the config that ConfigModule provides', async () => {
    await expect(queuesOf([ConfigModule.forRoot(appConfig('from-module')), TemporalModule])).resolves.toEqual([
      'from-module',
      'from-module',
    ]);
  });

  it('prefers the section given to forRoot and forRootAsync, with no global config needed', async () => {
    const config = Object.assign(new TemporalConfigSection(), { TASK_QUEUE: 'own' });

    await expect(queuesOf([TemporalModule.forRoot({ config })])).resolves.toEqual(['own', 'own']);
    await expect(queuesOf([TemporalModule.forRootAsync({ useFactory: () => ({ config }) })])).resolves.toEqual(['own', 'own']);
  });

  it('provides only the ports given to forTesting', async () => {
    const port = {} as TemporalPort;
    const moduleRef = await Test.createTestingModule({ imports: [TemporalModule.forTesting({ port })] }).compile();

    expect(moduleRef.get(TemporalPort)).toBe(port);
    expect(() => moduleRef.get(TemporalWorkerManager)).toThrow();
    await moduleRef.close();
  });

  it('fails clearly without a global config', async () => {
    await expect(Test.createTestingModule({ imports: [TemporalModule] }).compile()).rejects.toThrow(/BaseConfig\.setGlobal/);
  });
});
