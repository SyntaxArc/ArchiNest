import 'reflect-metadata';
import { Injectable, Module } from '@nestjs/common';
import { TransactionRunner, ConfigurationError, TypeOrmConfigSection } from '@archinest/core';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { TypeOrmAdapter } from './adapters/typeorm.adapter.js';
import { TypeOrmTransactionRunner } from './adapters/typeorm-transaction.runner.js';
import { TypeOrmService } from './adapters/typeorm.service.js';
import { InMemoryTypeOrmAdapter } from './mocks/in-memory.adapter.js';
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
    expect(dataSource.initialize).toHaveBeenCalledTimes(1);
  });

  it('applies the isolation level to the options of the data source', async () => {
    vi.spyOn(DataSource.prototype, 'initialize').mockImplementation(async function (this: DataSource) {
      return this;
    });
    try {
      const config = new TypeOrmConfigSection();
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
    const config = Object.assign(new TypeOrmConfigSection(), { HOST: '127.0.0.1', PORT: 1, CONNECT_TIMEOUT_MS: 500 });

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
