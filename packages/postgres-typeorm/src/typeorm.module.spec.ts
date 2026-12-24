import 'reflect-metadata';
import { Inject, Injectable, Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import {
  BaseConfig,
  ConfigModule,
  ConfigurationError,
  PostgresConfigSection,
  TransactionRunner,
  getTransactionRunnerToken,
} from '@archinest/core';
import { NestFactory } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TypeOrmAdapter } from './adapters/typeorm.adapter.js';
import { TypeOrmTransactionRunner } from './adapters/typeorm-transaction.runner.js';
import { TypeOrmService } from './adapters/typeorm.service.js';
import { getTypeOrmAdapterToken } from './data-source/tokens.js';
import { InMemoryTransactionRunner, InMemoryTypeOrmAdapter } from './mocks/in-memory.adapter.js';
import { TypeOrmAdapterPort } from './ports/typeorm-adapter.port.js';
import { TypeOrmModule, createTypeOrmService } from './typeorm.module.js';

function fakeDataSource(initialized = true): DataSource & { destroy: ReturnType<typeof vi.fn>; initialize: ReturnType<typeof vi.fn> } {
  const state = { isInitialized: initialized };
  const fake = {
    get isInitialized() {
      return state.isInitialized;
    },
    manager: {},
    options: { type: 'postgres' },
    initialize: vi.fn(async () => {
      state.isInitialized = true;
      return fake;
    }),
    destroy: vi.fn(async () => {
      state.isInitialized = false;
    }),
  };
  return fake as never;
}

describe('TypeOrmService', () => {
  it('initializes a data source once and destroys it on shutdown', async () => {
    const dataSource = fakeDataSource(false);
    const service = new TypeOrmService(dataSource);

    await service.connect();
    await service.connect();
    await service.onApplicationShutdown();
    await service.onApplicationShutdown();

    expect(dataSource.initialize).toHaveBeenCalledTimes(1);
    expect(dataSource.destroy).toHaveBeenCalledTimes(1);
  });

  it('exposes the settings it was built with', () => {
    expect(new TypeOrmService(fakeDataSource(), { countThreshold: 3 }).settings).toEqual({ countThreshold: 3 });
  });
});

describe('createTypeOrmService', () => {
  it('connects an uninitialized data source passed in', async () => {
    const dataSource = fakeDataSource(false);

    const service = await createTypeOrmService({ dataSource, countThreshold: 50, maxItems: 200 });

    expect(service.dataSource).toBe(dataSource);
    expect(service.settings).toEqual({ countThreshold: 50, maxItems: 200 });
    expect(service.dataSource).toBe(dataSource);
    expect(dataSource.initialize).toHaveBeenCalledTimes(1);
  });

  it('applies the isolation level to the options of the data source', async () => {
    vi.spyOn(DataSource.prototype, 'initialize').mockImplementation(async function (this: DataSource) {
      return this;
    });
    try {
      const config = new PostgresConfigSection();
      const section = await createTypeOrmService({ config, isolationLevel: 'SERIALIZABLE' });
      const raw = await createTypeOrmService({ dataSource: { type: 'postgres' }, isolationLevel: 'REPEATABLE READ' });

      expect(section.dataSource.options.isolationLevel).toBe('SERIALIZABLE');
      expect(raw.dataSource.options.isolationLevel).toBe('REPEATABLE READ');
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('refuses an isolation level for a data source it did not build', async () => {
    await expect(createTypeOrmService({ dataSource: fakeDataSource(), isolationLevel: 'SERIALIZABLE' })).rejects.toThrow(
      ConfigurationError,
    );
  });

  it('fails startup when the database cannot be reached', async () => {
    const config = Object.assign(new PostgresConfigSection(), { HOST: '127.0.0.1', PORT: 1, CONNECT_TIMEOUT: 1 });

    await expect(createTypeOrmService({ config })).rejects.toThrow();
  });
});

describe('TypeOrmModule', () => {
  @Injectable()
  class Consumer {
    constructor(
      readonly adapter: TypeOrmAdapter,
      readonly port: TypeOrmAdapterPort,
      readonly dataSource: DataSource,
      readonly service: TypeOrmService,
      readonly runner: TransactionRunner,
    ) {}
  }

  @Module({ providers: [Consumer] })
  class ConsumerModule {}

  it('wires the adapter, port, data source, service and runner with forRoot', async () => {
    const dataSource = fakeDataSource();
    @Module({ imports: [TypeOrmModule.forRoot({ dataSource, countThreshold: 7 }), ConsumerModule] })
    class AppModule {}

    const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
    const consumer = app.get(Consumer);

    expect(consumer.adapter).toBeInstanceOf(TypeOrmAdapter);
    expect(consumer.port).toBe(consumer.adapter);
    expect(consumer.dataSource).toBe(dataSource);
    expect(consumer.service.settings.countThreshold).toBe(7);
    expect(consumer.runner).toBeInstanceOf(TypeOrmTransactionRunner);
    expect(consumer.port).not.toBeInstanceOf(InMemoryTypeOrmAdapter);

    await app.close();

    expect(dataSource.destroy).toHaveBeenCalledTimes(1);
  });

  it('builds options asynchronously from injected providers', async () => {
    const dataSource = fakeDataSource(false);
    const FACTORY_INPUT = class FactoryInput {
      readonly countThreshold = 11;
    };
    @Module({ providers: [FACTORY_INPUT], exports: [FACTORY_INPUT] })
    class InputModule {}
    @Module({
      imports: [
        TypeOrmModule.forRootAsync({
          imports: [InputModule],
          inject: [FACTORY_INPUT],
          useFactory: (input: InstanceType<typeof FACTORY_INPUT>) => ({ dataSource, countThreshold: input.countThreshold }),
        }),
        ConsumerModule,
      ],
    })
    class AppModule {}

    const app = await NestFactory.createApplicationContext(AppModule, { logger: false });

    expect(app.get(TypeOrmService).settings.countThreshold).toBe(11);
    expect(dataSource.initialize).toHaveBeenCalledTimes(1);

    await app.close();
  });
});

describe('TypeOrmModule with the global config', () => {
  class AppConfig extends BaseConfig {}

  function isolated(env: Record<string, string> = {}): AppConfig {
    return AppConfig.load({ env: { POSTGRES__HOST: 'db.test', POSTGRES__COUNT_THRESHOLD: '5', ...env } });
  }

  @Injectable()
  class Both {
    constructor(
      readonly service: TypeOrmService,
      @Inject(getTransactionRunnerToken('postgres')) readonly postgres: TransactionRunner,
      readonly runner: TransactionRunner,
    ) {}
  }

  async function boot(module: DynamicModule | typeof TypeOrmModule, extra: DynamicModule[] = []) {
    const moduleRef = await Test.createTestingModule({
      imports: [...extra, module],
      providers: [Both],
    }).compile();
    return moduleRef;
  }

  beforeEach(() => {
    vi.spyOn(DataSource.prototype, 'initialize').mockImplementation(async function (this: DataSource) {
      return this;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    BaseConfig.clearGlobal();
  });

  it('connects with the POSTGRES section on a plain import', async () => {
    BaseConfig.setGlobal(isolated());

    const app = await boot(TypeOrmModule);
    const { service, postgres, runner } = app.get(Both);

    expect(service.dataSource.options).toMatchObject({ type: 'postgres', host: 'db.test' });
    expect(service.settings).toMatchObject({ countThreshold: 5, isolationLevel: 'REPEATABLE READ' });
    expect(postgres).toBe(runner);
  });

  it('works beside ConfigModule.forRoot and with a second plain application', async () => {
    const app = await boot(TypeOrmModule, [await ConfigModule.forRoot(isolated({ POSTGRES__DATABASE: 'billing' }))]);

    expect(app.get(TypeOrmService).dataSource.options.database).toBe('billing');
  });

  it('prefers a config given to forRoot and reads the global one in forRootAsync', async () => {
    BaseConfig.setGlobal(isolated());
    const config = Object.assign(new PostgresConfigSection(), { HOST: 'other.test' });

    const given = await boot(TypeOrmModule.forRoot({ config }));
    const later = await boot(TypeOrmModule.forRootAsync({ useFactory: () => ({ entities: [] }) }));

    expect(given.get(TypeOrmService).dataSource.options).toMatchObject({ host: 'other.test' });
    expect(later.get(TypeOrmService).dataSource.options).toMatchObject({ host: 'db.test' });
  });

  it('caches totals when the section enables the count cache', async () => {
    BaseConfig.setGlobal(isolated({ POSTGRES__COUNT_CACHE__IS_ENABLED: 'true' }));

    const app = await boot(TypeOrmModule);

    expect(app.get(TypeOrmService).settings.countCache).toBeDefined();
  });

  it('fails with a clear error without a global config', async () => {
    await expect(boot(TypeOrmModule)).rejects.toThrow(/BaseConfig.setGlobal/);
  });

  it('replaces the database with the in-memory store, also under a name', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [TypeOrmModule.forTesting(), TypeOrmModule.forTesting('reports')],
    }).compile();

    expect(moduleRef.get(TypeOrmAdapterPort)).toBeInstanceOf(InMemoryTypeOrmAdapter);
    expect(moduleRef.get(getTransactionRunnerToken('postgres'))).toBe(moduleRef.get(TransactionRunner));
    expect(moduleRef.get(getTypeOrmAdapterToken('reports'))).toBeInstanceOf(InMemoryTypeOrmAdapter);
    expect(moduleRef.get(getTransactionRunnerToken('reports'))).toBeInstanceOf(InMemoryTransactionRunner);
    expect(moduleRef.get(getTransactionRunnerToken('reports'))).not.toBe(moduleRef.get(TransactionRunner));
  });
});
