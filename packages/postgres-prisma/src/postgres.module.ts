import { Module } from '@nestjs/common';
import type {
  DynamicModule,
  InjectionToken,
  ModuleMetadata,
  OptionalFactoryDependency,
  Provider,
} from '@nestjs/common';
import { TransactionRunner, getTransactionRunnerToken, isDefaultDatabase } from '@archinest/core';
import { ClsPluginTransactional, getTransactionHostToken } from '@nestjs-cls/transactional';
import type { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { ClsModule, ClsService } from 'nestjs-cls';
import { PostgresAdapter } from './adapters/postgres.adapter.js';
import { PostgresTransactionRunner } from './adapters/postgres-transaction.runner.js';
import { PrismaService } from './adapters/prisma.service.js';
import { getPostgresAdapterToken, getPrismaClientToken, getPrismaServiceToken } from './ports/tokens.js';
import type { PrismaClientLike } from './ports/prisma-client.port.js';

export interface PostgresModuleOptions<TClient extends PrismaClientLike = PrismaClientLike> {
  client: TClient;
  name?: string;
}

export interface PostgresModuleAsyncOptions<TClient extends PrismaClientLike = PrismaClientLike>
  extends Pick<ModuleMetadata, 'imports'> {
  name?: string;
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => PostgresModuleOptions<TClient> | Promise<PostgresModuleOptions<TClient>>;
}

const POSTGRES_OPTIONS = Symbol('ARCHINEST_POSTGRES_OPTIONS');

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
          useFactory: (resolved: PostgresModuleOptions) => new PrismaService(resolved.client),
          inject: [POSTGRES_OPTIONS],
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
  if (isDefaultDatabase(name)) {
    return [PostgresAdapter, PostgresTransactionRunner, { provide: TransactionRunner, useExisting: PostgresTransactionRunner }];
  }
  const hostToken = getTransactionHostToken(name);
  return [
    {
      provide: getPostgresAdapterToken(name),
      useFactory: (host: ConstructorParameters<typeof PostgresAdapter>[0]) => new PostgresAdapter(host),
      inject: [hostToken],
    },
    {
      provide: getTransactionRunnerToken(name),
      useFactory: (host: TransactionHost, cls: ClsService) => new PostgresTransactionRunner(host, cls),
      inject: [hostToken, ClsService],
    },
  ];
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
    const clientModule = PostgresClientModule.register(options);
    const plugin = new ClsPluginTransactional({
      ...(isDefaultDatabase(name) ? {} : { connectionName: name as string }),
      imports: [clientModule],
      adapter: new TransactionalAdapterPrisma({
        prismaInjectionToken: getPrismaClientToken(name),
        sqlFlavor: 'postgresql',
      }),
    });
    const exported = isDefaultDatabase(name)
      ? [PostgresAdapter, TransactionRunner]
      : [getPostgresAdapterToken(name), getTransactionRunnerToken(name)];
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
      exports: [clientModule, ...exported],
    };
  }
}
