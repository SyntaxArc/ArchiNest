import 'reflect-metadata';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { BaseConfig, ConfigModule, ParsianShaparakConfigSection } from '@archinest/core';
import type { ModuleMetadata } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ParsianShaparakPaymentAdapter } from './adapters/parsian-ipg.adapter.js';
import { ParsianIpgModule } from './parsian-ipg.module.js';
import { ParsianShaparakPaymentPort } from './ports/parsian-ipg.port.js';

const WSDL = '<definitions xmlns="http://schemas.xmlsoap.org/wsdl/" targetNamespace="https://pec.test/"/>';

class AppConfig extends BaseConfig {}

let server: Server;
let url: string;

const env = (): Record<string, string> => ({
  PARSIAN_SHAPARAK__LOGIN_ACCOUNT: 'account',
  PARSIAN_SHAPARAK__PAYMENT_WSDL_URL: url,
  PARSIAN_SHAPARAK__CONFIRM_WSDL_URL: url,
  PARSIAN_SHAPARAK__REVERSAL_WSDL_URL: url,
});

const appConfig = (): AppConfig => AppConfig.load({ env: env() });

async function connects(imports: NonNullable<ModuleMetadata['imports']>): Promise<void> {
  const module = await Test.createTestingModule({ imports }).compile();
  const adapter = module.get(ParsianShaparakPaymentAdapter, { strict: false });
  expect(module.get(ParsianShaparakPaymentPort, { strict: false })).toBe(adapter);
  await module.close();
}

describe('ParsianIpgModule', () => {
  beforeAll(async () => {
    server = createServer((_request, response) => response.end(WSDL));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/Sale.asmx?WSDL`;
  });
  afterAll(() => {
    server.close();
  });
  afterEach(() => BaseConfig.clearGlobal());

  it('reads the global config as a plain import', async () => {
    BaseConfig.setGlobal(appConfig());

    await connects([ParsianIpgModule]);
    expect(new ParsianShaparakPaymentAdapter().closed).toBe(false);
  });

  it('reads the config that ConfigModule loaded', async () => {
    await connects([ConfigModule.forRoot(appConfig()), ParsianIpgModule]);
  });

  it('takes a config from forRoot and forRootAsync without a global one', async () => {
    const config: ParsianShaparakConfigSection = appConfig().PARSIAN_SHAPARAK;

    await connects([ParsianIpgModule.forRoot({ config })]);
    await connects([ParsianIpgModule.forRootAsync({ useFactory: async () => ({ config }) })]);
  });

  it('serves the given port in forTesting', async () => {
    const port = {} as ParsianShaparakPaymentPort;
    const module = await Test.createTestingModule({ imports: [ParsianIpgModule.forTesting({ port })] }).compile();

    expect(module.get(ParsianShaparakPaymentPort, { strict: false })).toBe(port);
    await module.close();
  });

  it('says how to set the global config when there is none', async () => {
    await expect(Test.createTestingModule({ imports: [ParsianIpgModule] }).compile()).rejects.toThrow(/set global configs/);
  });
});
