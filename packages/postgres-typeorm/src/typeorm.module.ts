import { Module, forwardRef } from '@nestjs/common';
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
  GLOBAL_CONFIG,
  getTransactionRunnerToken,
  isDefaultDatabase,
  readyConfig,
} from '@archinest/core';
import type { BaseConfig, CountCacheOptions, DatabaseType, PostgresConfigSection } from '@archinest/core';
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
import type { TypeOrmDialect, TypeOrmSettings } from './adapters/typeorm.service.js';
import { createDataSource, isDataSource } from './data-source/data-source.options.js';
import type { PostgresSourceInput } from './data-source/data-source.options.js';
import { getDataSourceToken, getTypeOrmAdapterToken, getTypeOrmServiceToken } from './data-source/tokens.js';
import { InMemoryTypeOrmModule } from './mocks/in-memory.adapter.js';
import { TypeOrmAdapterPort } from './ports/typeorm-adapter.port.js';

export interface TypeOrmRuntimeOptions {
  countThreshold?: number;
  maxItems?: number;
  countCache?: CountCacheOptions;
  isolationLevel?: IsolationLevel;
  sessionIsolationLevel?: string;
  dialect?: TypeOrmDialect;
}

export type TypeOrmSectionInput = Omit<PostgresSourceInput, 'config'> & { config?: PostgresConfigSection };

export interface TypeOrmDataSourceInput {
  dataSource: DataSourceOptions | DataSource;
}

export type TypeOrmModuleOptions = (TypeOrmSectionInput | TypeOrmDataSourceInput) & TypeOrmRuntimeOptions;

export interface TypeOrmNamedOptions {
  name?: string;
  database?: DatabaseType;
}

export interface TypeOrmModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'>, TypeOrmNamedOptions {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => TypeOrmModuleOptions | Promise<TypeOrmModuleOptions>;
}

const TYPEORM_OPTIONS = Symbol('ARCHINEST_TYPEORM_OPTIONS');

function withIsolationLevel(
  source: PostgresSourceInput | DataSourceOptions | DataSource,
  isolationLevel: IsolationLevel | undefined,
): PostgresSourceInput | DataSourceOptions | DataSource {
  if (isolationLevel === undefined) return source;
  if (isDataSource(source)) {
    throw new ConfigurationError(
      { operation: 'typeorm.isolationLevel' },
      { message: 'isolationLevel cannot be applied to an existing DataSource, set it in the options of that DataSource' },
    );
  }
  if ('config' in source) return { ...source, overrides: { ...source.overrides, isolationLevel } };
  return { ...source, isolationLevel };
}

async function sectionOf(options: TypeOrmModuleOptions, config?: BaseConfig): Promise<PostgresConfigSection | undefined> {
  if ('dataSource' in options) return undefined;
  return options.config ?? (await readyConfig(config)).POSTGRES;
}

function countCacheOf(options: TypeOrmModuleOptions, section: PostgresConfigSection | undefined): CountCache | undefined {
  if (options.countCache !== undefined) return new CountCache(options.countCache);
  if (section === undefined || !section.COUNT_CACHE.IS_ENABLED) return undefined;
  return new CountCache({ maxSize: section.COUNT_CACHE.MAX_SIZE, ttlSeconds: section.COUNT_CACHE.TTL_SECONDS });
}

function settingsOf(
  options: TypeOrmModuleOptions,
  section: PostgresConfigSection | undefined,
  dataSource: DataSource,
): TypeOrmSettings {
  const countCache = countCacheOf(options, section);
  const countThreshold = options.countThreshold ?? section?.COUNT_THRESHOLD;
  const isolationLevel =
    options.sessionIsolationLevel ?? (dataSource.options as { isolationLevel?: string }).isolationLevel;
  return {
    ...(countCache === undefined ? {} : { countCache }),
    ...(countThreshold === undefined ? {} : { countThreshold }),
    ...(isolationLevel === undefined ? {} : { isolationLevel }),
    ...(options.dialect === undefined ? {} : { dialect: options.dialect }),
    ...(options.maxItems === undefined ? {} : { maxItems: options.maxItems }),
  };
}

export async function createTypeOrmService(options: TypeOrmModuleOptions, config?: BaseConfig): Promise<TypeOrmService> {
  const section = await sectionOf(options, config);
  const source = 'dataSource' in options ? options.dataSource : { ...options, config: section as PostgresConfigSection };
  const dataSource = createDataSource(withIsolationLevel(source, options.isolationLevel));
  const service = new TypeOrmService(dataSource, settingsOf(options, section, dataSource));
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
          useFactory: (resolved: TypeOrmModuleOptions, config?: BaseConfig) => createTypeOrmService(resolved, config),
          inject: [TYPEORM_OPTIONS, GLOBAL_CONFIG],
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

function providersFor(name: string | undefined, database: DatabaseType): Provider[] {
  if (isDefaultDatabase(name)) {
    return [
      TypeOrmAdapter,
      TypeOrmTransactionRunner,
      { provide: TypeOrmAdapterPort, useExisting: TypeOrmAdapter },
      { provide: TransactionRunner, useExisting: TypeOrmTransactionRunner },
      { provide: getTransactionRunnerToken(database), useExisting: TypeOrmTransactionRunner },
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
      useFactory: (host: TransactionHost<TransactionalAdapterTypeOrm>, cls: ClsService, service: TypeOrmService) =>
        new TypeOrmTransactionRunner(host, cls, service),
      inject: [hostToken, ClsService, getTypeOrmServiceToken(name)],
    },
  ];
}

function exportsFor(name: string | undefined, database: DatabaseType): InjectionToken[] {
  if (isDefaultDatabase(name)) {
    return [TypeOrmAdapter, TypeOrmAdapterPort, TransactionRunner, getTransactionRunnerToken(database)];
  }
  return [getTypeOrmAdapterToken(name), getTransactionRunnerToken(name)];
}

@Module({})
class TypeOrmConnectionModule {}

let plainImport: DynamicModule | undefined;

@Module({ imports: [forwardRef(() => (plainImport ??= TypeOrmModule.forRoot()))] })
export class TypeOrmModule {
  static forRoot(options: TypeOrmModuleOptions & TypeOrmNamedOptions = {}): DynamicModule {
    return TypeOrmModule.forRootAsync({
      ...(options.name === undefined ? {} : { name: options.name }),
      ...(options.database === undefined ? {} : { database: options.database }),
      useFactory: () => options,
    });
  }

  static forRootAsync(options: TypeOrmModuleAsyncOptions): DynamicModule {
    const { name, database = 'postgres' } = options;
    const clientModule = TypeOrmClientModule.register(options);
    const plugin = connectionPlugin(clientModule, name);
    return {
      module: TypeOrmConnectionModule,
      global: true,
      imports: [
        clientModule,
        isDefaultDatabase(name)
          ? ClsModule.forRoot({ global: true, middleware: { mount: true }, plugins: [plugin] })
          : ClsModule.registerPlugins([plugin]),
      ],
      providers: providersFor(name, database),
      exports: [clientModule, ...exportsFor(name, database)],
    };
  }

  static forTesting(name?: string): DynamicModule {
    return InMemoryTypeOrmModule.forRoot(name);
  }
}
