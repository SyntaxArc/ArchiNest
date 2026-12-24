import 'reflect-metadata';
import { BaseConfig, ConfigModule, SamanShaparakConfigSection } from '@archinest/core';
import type { ModuleMetadata } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { SamanShaparakPaymentAdapter } from './adapters/saman-ipg.adapter.js';
import { SamanNeoPgShaparakPaymentAdapter } from './adapters/saman-neo-pg.adapter.js';
import { SamanShaparakPaymentPort } from './ports/saman-ipg.port.js';
import { SamanIpgModule } from './saman-ipg.module.js';

class AppConfig extends BaseConfig {}

const appConfig = (): AppConfig => AppConfig.load({ env: { SAMAN_SHAPARAK__TERMINAL_ID: '1234', SAMAN_SHAPARAK__TIMEOUT: '7' } });

async function adapterOf(imports: NonNullable<ModuleMetadata['imports']>): Promise<SamanShaparakPaymentAdapter> {
  const module = await Test.createTestingModule({ imports }).compile();
  const adapter = module.get(SamanShaparakPaymentAdapter, { strict: false });
  expect(module.get(SamanShaparakPaymentPort, { strict: false })).toBe(adapter);
  await module.close();
  return adapter;
}

describe('SamanIpgModule', () => {
  afterEach(() => BaseConfig.clearGlobal());

  it('reads the global config as a plain import', async () => {
    BaseConfig.setGlobal(appConfig());

    expect((await adapterOf([SamanIpgModule])).timeoutSeconds).toBe(7);
    expect(new SamanShaparakPaymentAdapter().timeoutSeconds).toBe(7);
    expect(await adapterOf([SamanIpgModule.forRoot({ neoPg: true })])).toBeInstanceOf(SamanNeoPgShaparakPaymentAdapter);
  });

  it('reads the config that ConfigModule loaded', async () => {
    expect((await adapterOf([ConfigModule.forRoot(appConfig()), SamanIpgModule])).timeoutSeconds).toBe(7);
  });

  it('takes a config from forRoot and forRootAsync without a global one', async () => {
    const config = Object.assign(new SamanShaparakConfigSection(), { TERMINAL_ID: '9', TIMEOUT: 3 });

    expect((await adapterOf([SamanIpgModule.forRoot({ config })])).timeoutSeconds).toBe(3);
    expect((await adapterOf([SamanIpgModule.forRootAsync({ useFactory: async () => ({ config }) })])).timeoutSeconds).toBe(3);
  });

  it('serves the given port in forTesting', async () => {
    const port = {} as SamanShaparakPaymentPort;
    const module = await Test.createTestingModule({ imports: [SamanIpgModule.forTesting({ port })] }).compile();

    expect(module.get(SamanShaparakPaymentPort, { strict: false })).toBe(port);
    await module.close();
  });

  it('says how to set the global config when there is none', async () => {
    await expect(Test.createTestingModule({ imports: [SamanIpgModule] }).compile()).rejects.toThrow(/set global configs/);
  });
});
