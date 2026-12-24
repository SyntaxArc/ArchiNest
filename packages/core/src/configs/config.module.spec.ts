import 'reflect-metadata';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Injectable, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { ConfigurationError } from '../models/errors/system.errors.js';
import { runtimeSettings } from '../models/runtime-settings.js';
import { BaseConfig } from './base.config.js';
import { ConfigModule, GLOBAL_CONFIG, readyConfig, resolveConfig } from './config.module.js';

class BillingSection {
  CURRENCY = 'USD';
}

class AppConfig extends BaseConfig {
  BILLING = new BillingSection();
}

const load = (env: Record<string, string> = {}): AppConfig => AppConfig.load({ env });

afterEach(() => BaseConfig.clearGlobal());

describe('the global configuration', () => {
  it('is set once and read anywhere with its own type', () => {
    const config = BaseConfig.setGlobal(load({ BILLING__CURRENCY: 'EUR' }));

    expect(BaseConfig.globalConfig()).toBe(config);
    expect(AppConfig.globalConfig().BILLING.CURRENCY).toBe('EUR');
    expect(runtimeSettings()).toBe(config);
  });

  it('explains what to do when it is missing or of another class', () => {
    expect(() => BaseConfig.globalConfig()).toThrow(ConfigurationError);
    expect(() => BaseConfig.globalConfig()).toThrow(/BaseConfig.setGlobal\(new AppConfig\(\)\) or ConfigModule.forRoot\(AppConfig\)/);

    BaseConfig.setGlobal(BaseConfig.load({ env: {} }));
    expect(() => AppConfig.globalConfig()).toThrow(/is a BaseConfig, not a AppConfig/);
  });

  it('loads an instance that was only constructed', () => {
    class IsolatedConfig extends BaseConfig {
      static override readonly sources = { env: { APP_NAME: 'orders' } };
    }

    expect(BaseConfig.setGlobal(new IsolatedConfig()).OTEL.SERVICE_NAME).toBe('orders');
  });

  it('is what resolveConfig falls back to', async () => {
    const [global, own] = [BaseConfig.setGlobal(load()), load()];

    expect(resolveConfig()).toBe(global);
    expect(resolveConfig(own)).toBe(own);
    await expect(readyConfig()).resolves.toBe(global);
  });
});

@Injectable()
class Reader {
  constructor(
    readonly base: BaseConfig,
    readonly app: AppConfig,
    readonly service: ConfigService,
  ) {}
}

describe('ConfigModule', () => {
  it('provides the configuration under every name, in every module', async () => {
    @Module({ providers: [Reader], exports: [Reader] })
    class FeatureModule {}

    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot(load({ APP_NAME: 'orders', HTTP__SERVE_PORT: '8080' })), FeatureModule],
    }).compile();
    const reader = moduleRef.get(Reader);

    expect(reader.app).toBeInstanceOf(AppConfig);
    expect(reader.base).toBe(reader.app);
    expect(reader.app).toBe(BaseConfig.globalConfig());
    expect(reader.service.get('APP_NAME')).toBe('orders');
    expect(reader.service.get('HTTP.SERVE_PORT')).toBe(8080);
  });

  it('is ready as soon as forRoot was called', () => {
    void ConfigModule.forRoot(AppConfig, { env: { APP_NAME: 'orders' } });

    expect(BaseConfig.globalConfig().APP_NAME).toBe('orders');
  });

  it('works as a plain import over a configuration that is already global', async () => {
    const config = BaseConfig.setGlobal(load());
    const moduleRef = await Test.createTestingModule({ imports: [ConfigModule] }).compile();

    expect(moduleRef.get(BaseConfig)).toBe(config);
  });

  it('is optional for modules that inject GLOBAL_CONFIG', async () => {
    const token = Symbol('port');
    const provider = {
      provide: token,
      useFactory: (config?: BaseConfig) => resolveConfig(config).HTTP.SERVE_PORT,
      inject: [GLOBAL_CONFIG],
    };
    BaseConfig.setGlobal(load({ HTTP__SERVE_PORT: '4000' }));
    const moduleRef = await Test.createTestingModule({ providers: [provider] }).compile();

    expect(moduleRef.get(token)).toBe(4000);
  });

  it('stops the start with every issue of an invalid configuration', async () => {
    const start = Test.createTestingModule({ imports: [ConfigModule.forRoot(AppConfig, { env: { HTTP__SERVE_PORT: 'abc' } })] }).compile();

    await expect(start).rejects.toThrow(/HTTP__SERVE_PORT must be a number/);
  });

  it('waits for Vault', async () => {
    const server = createServer((_request, response) => response.end(JSON.stringify({ data: { data: { APP_NAME: 'from-vault' } } })));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const env = {
      VAULT__ENABLED: 'true',
      VAULT__ADDR: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      VAULT__TOKEN: 'token',
      VAULT__SECRET_PATHS: 'app',
    };
    try {
      const module = ConfigModule.forRoot(AppConfig, { env });
      expect(() => BaseConfig.globalConfig()).toThrow(ConfigurationError);

      expect((await readyConfig()).APP_NAME).toBe('from-vault');
      const moduleRef = await Test.createTestingModule({ imports: [module] }).compile();
      expect(moduleRef.get(AppConfig).APP_NAME).toBe('from-vault');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
