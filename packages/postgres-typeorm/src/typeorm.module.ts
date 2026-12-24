import { Module } from '@nestjs/common';
import type {
  DynamicModule,
  InjectionToken,
  ModuleMetadata,
  OptionalFactoryDependency,
  Provider,
} from '@nestjs/common';
import {
  TransactionRunner,
  ConfigurationError,
  CountCache,
  DatabaseConnectionError,
  getTransactionRunnerToken,
  isDefaultDatabase,
} from '@archinest/core';
import type { CountCacheOptions } from '@archinest/core';
import { ClsPluginTransactional, getTransactionHostToken } from '@nestjs-cls/transactional';
import type { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { ClsModule, ClsService } from 'nestjs-cls';
import { DataSource } from 'typeorm';
import type { DataSourceOptions } from 'typeorm';
import type { IsolationLevel } from 'typeorm/driver/types/IsolationLevel.js';
import { TypeOrmAdapter } from './adapters/typeorm.adapter.js';
import { TypeOrmTransactionRunner } from './adapters/typeorm-transaction.runner.js';
import { TypeOrmService } from './adapters/typeorm.service.js';
import type { TypeOrmDialect } from './adapters/typeorm.service.js';
import { createDataSource, isDataSource, isPostgresSourceInput } from './data-source/data-source.options.js';
import type { PostgresSourceInput } from './data-source/data-source.options.js';
import { getDataSourceToken, getTypeOrmAdapterToken, getTypeOrmServiceToken } from './data-source/tokens.js';
import { TypeOrmAdapterPort } from './ports/typeorm-adapter.port.js';

export interface TypeOrmRuntimeOptions {
  countThreshold?: number;
  maxItems?: number;
  countCache?: CountCacheOptions;
  isolationLevel?: IsolationLevel;
  dialect?: TypeOrmDialect;
}

export interface TypeOrmDataSourceInput {
  dataSource: DataSourceOptions | DataSource;
}

export type TypeOrmModuleOptions = (PostgresSourceInput | TypeOrmDataSourceInput) & TypeOrmRuntimeOptions;

export interface TypeOrmNamedOptions {
  name?: string;
}

export interface TypeOrmModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'>, TypeOrmNamedOptions {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => TypeOrmModuleOptions | Promise<TypeOrmModuleOptions>;
}

const TYPEORM_OPTIONS = Symbol('ARCHINEST_TYPEORM_OPTIONS');

function sourceOf(options: TypeOrmModuleOptions): PostgresSourceInput | DataSourceOptions | DataSource {
  const source = 'dataSource' in options ? options.dataSource : options;
  const { isolationLevel } = options;
  if (isolationLevel === undefined) return source;
  if (isDataSource(source)) {
    throw new ConfigurationError(
      { operation: 'typeorm.isolationLevel' },
      { message: 'isolationLevel cannot be applied to an existing DataSource, set it in the options of that DataSource' },
    );
  }
  if (isPostgresSourceInput(source)) return { ...source, overrides: { ...source.overrides, isolationLevel } };
  return { ...source, isolationLevel };
}

function thresholdOf(options: TypeOrmModuleOptions): number | undefined {
  if (options.countThreshold !== undefined) return options.countThreshold;
  return isPostgresSourceInput(options) ? options.config.COUNT_THRESHOLD : undefined;
}

function countCacheOf(options: TypeOrmModuleOptions): CountCache | undefined {
  if (options.countCache !== undefined) return new CountCache(options.countCache);
  if (!isPostgresSourceInput(options) || options.config.COUNT_CACHE_IS_ENABLED !== true) return undefined;
  return new CountCache({
    maxSize: options.config.COUNT_CACHE_MAX_SIZE ?? 1000,
    ttlSeconds: options.config.COUNT_CACHE_TTL_SECONDS ?? 60,
  });
}

export async function createTypeOrmService(options: TypeOrmModuleOptions): Promise<TypeOrmService> {
  const countCache = countCacheOf(options);
  const service = new TypeOrmService(createDataSource(sourceOf(options)), {
    ...(countCache === undefined ? {} : { countCache }),
    ...(options.dialect === undefined ? {} : { dialect: options.dialect }),
    ...(thresholdOf(options) === undefined ? {} : { countThreshold: thresholdOf(options) as number }),
    ...(options.maxItems === undefined ? {} : { maxItems: options.maxItems }),
  });
  try {
    await service.connect();
  } catch (error) {
    throw new DatabaseConnectionError(undefined, { cause: error });
  }
  return service;
}

@Module({})
class TypeOrmClientModule {
  static register(options: TypeOrmModuleAsyncOptions): DynamicModule {
    const serviceToken = getTypeOrmServiceToken(options.name);
    const dataSourceToken = getDataSourceToken(options.name);
    return {
      module: TypeOrmClientModule,
      imports: options.imports ?? [],
      providers: [
        { provide: TYPEORM_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] },
        {
          provide: serviceToken,
          useFactory: (resolved: TypeOrmModuleOptions) => createTypeOrmService(resolved),
          inject: [TYPEORM_OPTIONS],
        },
        {
          provide: dataSourceToken,
          useFactory: (service: TypeOrmService) => service.dataSource,
          inject: [serviceToken],
        },
      ],
      exports: [serviceToken, dataSourceToken, TYPEORM_OPTIONS],
    };
  }
}

function connectionPlugin(clientModule: DynamicModule, name: string | undefined): ClsPluginTransactional {
  return new ClsPluginTransactional({
    ...(isDefaultDatabase(name) ? {} : { connectionName: name as string }),
    imports: [clientModule],
    adapter: new TransactionalAdapterTypeOrm({ dataSourceToken: getDataSourceToken(name) }),
  });
}

function providersFor(name: string | undefined): Provider[] {
  if (isDefaultDatabase(name)) {
    return [
      TypeOrmAdapter,
      TypeOrmTransactionRunner,
      { provide: TypeOrmAdapterPort, useExisting: TypeOrmAdapter },
      { provide: TransactionRunner, useExisting: TypeOrmTransactionRunner },
    ];
  }
  const hostToken = getTransactionHostToken(name);
  return [
    {
      provide: getTypeOrmAdapterToken(name),
      useFactory: (host: TransactionHost<TransactionalAdapterTypeOrm>, service: TypeOrmService) =>
        new TypeOrmAdapter(host, service),
      inject: [hostToken, getTypeOrmServiceToken(name)],
    },
    {
      provide: getTransactionRunnerToken(name),
      useFactory: (host: TransactionHost, cls: ClsService, service: TypeOrmService) => new TypeOrmTransactionRunner(host, cls, service),
      inject: [hostToken, ClsService, getTypeOrmServiceToken(name)],
    },
  ];
}

@Module({})
export class TypeOrmModule {
  static forRoot(options: TypeOrmModuleOptions & TypeOrmNamedOptions): DynamicModule {
    return TypeOrmModule.forRootAsync({
      ...(options.name === undefined ? {} : { name: options.name }),
      useFactory: () => options,
    });
  }

  static forRootAsync(options: TypeOrmModuleAsyncOptions): DynamicModule {
    const { name } = options;
    const clientModule = TypeOrmClientModule.register(options);
    const plugin = connectionPlugin(clientModule, name);
    const providers = providersFor(name);
    const exported = isDefaultDatabase(name)
      ? [TypeOrmAdapter, TypeOrmAdapterPort, TransactionRunner]
      : [getTypeOrmAdapterToken(name), getTransactionRunnerToken(name)];
    return {
      module: TypeOrmModule,
      global: true,
      imports: [
        clientModule,
        isDefaultDatabase(name)
          ? ClsModule.forRoot({ global: true, middleware: { mount: true }, plugins: [plugin] })
          : ClsModule.registerPlugins([plugin]),
      ],
      providers,
      exports: [clientModule, ...exported],
    };
  }
}
