import { Module } from '@nestjs/common';
import type {
  DynamicModule,
  InjectionToken,
  ModuleMetadata,
  OptionalFactoryDependency,
  Provider,
} from '@nestjs/common';
import {
  CountCache,
  GLOBAL_CONFIG,
  PostgresConfigSection,
  TransactionRunner,
  getTransactionRunnerToken,
  isDefaultDatabase,
  normalizeIsolationLevel,
  readyConfig,
} from '@archinest/core';
import type { BaseConfig, CountCacheOptions, IsolationLevel } from '@archinest/core';
import { ClsPluginTransactional, getTransactionHostToken } from '@nestjs-cls/transactional';
import type { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { ClsModule, ClsService } from 'nestjs-cls';
import { PostgresAdapter } from './adapters/postgres.adapter.js';
import { PostgresTransactionRunner } from './adapters/postgres-transaction.runner.js';
import { createPrismaClient } from './adapters/prisma-client.factory.js';
import type { PrismaClientSource } from './adapters/prisma-client.factory.js';
import { PrismaService } from './adapters/prisma.service.js';
import type { PrismaSettings } from './adapters/prisma.service.js';
import { getPostgresAdapterToken, getPrismaClientToken, getPrismaServiceToken } from './ports/tokens.js';
import type { PrismaClientLike } from './ports/prisma-client.port.js';

export interface PostgresModuleOptions<TClient extends PrismaClientLike = PrismaClientLike> {
  client: PrismaClientSource<TClient>;
  config?: PostgresConfigSection;
  name?: string;
  isolationLevel?: IsolationLevel;
  countThreshold?: number;
  countCache?: CountCacheOptions;
  maxItems?: number;
}

export interface PostgresModuleAsyncOptions<TClient extends PrismaClientLike = PrismaClientLike>
  extends Pick<ModuleMetadata, 'imports'> {
  name?: string;
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => PostgresModuleOptions<TClient> | Promise<PostgresModuleOptions<TClient>>;
}

const POSTGRES_OPTIONS = Symbol('ARCHINEST_POSTGRES_OPTIONS');

function countCacheOf(options: PostgresModuleOptions, section: PostgresConfigSection): CountCache | undefined {
  if (options.countCache !== undefined) return new CountCache(options.countCache);
  if (!section.COUNT_CACHE.IS_ENABLED) return undefined;
  return new CountCache({ maxSize: section.COUNT_CACHE.MAX_SIZE, ttlSeconds: section.COUNT_CACHE.TTL_SECONDS });
}

function settingsOf(options: PostgresModuleOptions, section: PostgresConfigSection): PrismaSettings {
  const isolationLevel = options.isolationLevel ?? normalizeIsolationLevel(section.ISOLATION_LEVEL);
  const countCache = countCacheOf(options, section);
  return {
    countThreshold: options.countThreshold ?? section.COUNT_THRESHOLD,
    ...(isolationLevel === undefined ? {} : { isolationLevel }),
    ...(countCache === undefined ? {} : { countCache }),
    ...(options.maxItems === undefined ? {} : { maxItems: options.maxItems }),
  };
}

async function sectionOf(options: PostgresModuleOptions, config?: BaseConfig): Promise<PostgresConfigSection> {
  if (options.config !== undefined) return options.config;
  if (typeof options.client === 'function') return (await readyConfig(config)).POSTGRES;
  const available = await readyConfig(config).catch(() => undefined);
  return available?.POSTGRES ?? new PostgresConfigSection();
}

async function createPrismaService(options: PostgresModuleOptions, config?: BaseConfig): Promise<PrismaService> {
  const section = await sectionOf(options, config);
  return new PrismaService(createPrismaClient(options.client, section), settingsOf(options, section));
}

@Module({})
class PostgresClientModule {
  static register(options: PostgresModuleAsyncOptions): DynamicModule {
    const serviceToken = getPrismaServiceToken(options.name);
    const clientToken = getPrismaClientToken(options.name);
    return {
      module: PostgresClientModule,
      imports: options.imports ?? [],
      providers: [
        { provide: POSTGRES_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] },
        {
          provide: serviceToken,
          useFactory: (resolved: PostgresModuleOptions, config?: BaseConfig) => createPrismaService(resolved, config),
          inject: [POSTGRES_OPTIONS, GLOBAL_CONFIG],
        },
        {
          provide: clientToken,
          useFactory: (service: PrismaService) => service.client,
          inject: [serviceToken],
        },
      ],
      exports: [serviceToken, clientToken],
    };
  }
}

function providersFor(name: string | undefined): Provider[] {
  const hostToken = getTransactionHostToken(name);
  const adapterToken = getPostgresAdapterToken(name);
  const runnerToken = isDefaultDatabase(name) ? PostgresTransactionRunner : getTransactionRunnerToken(name);
  const providers: Provider[] = [
    {
      provide: adapterToken,
      useFactory: (host: ConstructorParameters<typeof PostgresAdapter>[0], service: PrismaService) =>
        new PostgresAdapter(host, service.settings),
      inject: [hostToken, getPrismaServiceToken(name)],
    },
    {
      provide: runnerToken,
      useFactory: (host: TransactionHost<TransactionalAdapterPrisma>, cls: ClsService, service: PrismaService) =>
        new PostgresTransactionRunner(host, cls, service.settings.isolationLevel),
      inject: [hostToken, ClsService, getPrismaServiceToken(name)],
    },
  ];
  if (!isDefaultDatabase(name)) return providers;
  return [
    ...providers,
    { provide: TransactionRunner, useExisting: PostgresTransactionRunner },
    { provide: getTransactionRunnerToken('postgres'), useExisting: PostgresTransactionRunner },
  ];
}

function exportsFor(name: string | undefined): InjectionToken[] {
  if (isDefaultDatabase(name)) return [PostgresAdapter, TransactionRunner, getTransactionRunnerToken('postgres')];
  return [getPostgresAdapterToken(name), getTransactionRunnerToken(name)];
}

@Module({})
export class PostgresModule {
  static forRoot<TClient extends PrismaClientLike>(options: PostgresModuleOptions<TClient>): DynamicModule {
    return PostgresModule.forRootAsync({
      ...(options.name === undefined ? {} : { name: options.name }),
      useFactory: () => options,
    });
  }

  static forRootAsync<TClient extends PrismaClientLike>(options: PostgresModuleAsyncOptions<TClient>): DynamicModule {
    const { name } = options;
    const clientModule = PostgresClientModule.register(options as unknown as PostgresModuleAsyncOptions);
    const plugin = new ClsPluginTransactional({
      ...(isDefaultDatabase(name) ? {} : { connectionName: name as string }),
      imports: [clientModule],
      adapter: new TransactionalAdapterPrisma({
        prismaInjectionToken: getPrismaClientToken(name),
        sqlFlavor: 'postgresql',
      }),
    });
    return {
      module: PostgresModule,
      global: true,
      imports: [
        clientModule,
        isDefaultDatabase(name)
          ? ClsModule.forRoot({ global: true, middleware: { mount: true }, plugins: [plugin] })
          : ClsModule.registerPlugins([plugin]),
      ],
      providers: providersFor(name),
      exports: [clientModule, ...exportsFor(name)],
    };
  }
}
