import 'reflect-metadata';
import { BaseConfig, ConfigModule, EmailConfigSection } from '@archinest/core';
import type { ModuleMetadata } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { EmailAdapter } from './adapters/email.adapter.js';
import { EmailModule } from './email.module.js';
import { EmailPort } from './ports/email.port.js';

class AppConfig extends BaseConfig {}

const appConfig = (): AppConfig => AppConfig.load({ env: { EMAIL__SMTP_SERVER: 'mail.test', EMAIL__POOL__SIZE: '2' } });

async function poolSize(imports: NonNullable<ModuleMetadata['imports']>): Promise<number> {
  const module = await Test.createTestingModule({ imports }).compile();
  const adapter = module.get(EmailAdapter, { strict: false });
  expect(module.get(EmailPort, { strict: false })).toBe(adapter);
  const size = adapter.connectionPool.idleConnections.length;
  await module.close();
  return size;
}

describe('EmailModule', () => {
  afterEach(() => BaseConfig.clearGlobal());

  it('reads the global config as a plain import', async () => {
    BaseConfig.setGlobal(appConfig());

    expect(await poolSize([EmailModule])).toBe(2);
    expect(new EmailAdapter().connectionPool.idleConnections).toHaveLength(2);
  });

  it('reads the config that ConfigModule loaded', async () => {
    expect(await poolSize([ConfigModule.forRoot(appConfig()), EmailModule])).toBe(2);
  });

  it('takes a config from forRoot and forRootAsync without a global one', async () => {
    const section = Object.assign(new EmailConfigSection(), { SMTP_SERVER: 'other.test' });

    expect(await poolSize([EmailModule.forRoot({ config: section })])).toBe(5);
    expect(await poolSize([EmailModule.forRootAsync({ useFactory: async () => ({ config: section }) })])).toBe(5);
  });

  it('serves the given port in forTesting', async () => {
    const port: EmailPort = { sendEmail: async () => undefined };
    const module = await Test.createTestingModule({ imports: [EmailModule.forTesting({ port })] }).compile();

    expect(module.get(EmailPort, { strict: false })).toBe(port);
    await module.close();
  });

  it('says how to set the global config when there is none', async () => {
    await expect(Test.createTestingModule({ imports: [EmailModule] }).compile()).rejects.toThrow(/set global configs/);
  });
});
