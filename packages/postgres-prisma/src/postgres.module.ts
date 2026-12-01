import { Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import { AtomicRunner } from '@archinest/core';
import { ClsPluginTransactional } from '@nestjs-cls/transactional';
import { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { ClsModule } from 'nestjs-cls';
import { PostgresAdapter } from './adapters/postgres.adapter.js';
import { PostgresAtomicRunner } from './adapters/postgres-atomic.runner.js';
import { PrismaService } from './adapters/prisma.service.js';
import { PrismaClientRef } from './ports/prisma-client.port.js';
import type { PrismaClientLike } from './ports/prisma-client.port.js';

export interface PostgresModuleOptions<TClient extends PrismaClientLike = PrismaClientLike> {
  client: TClient;
}

export interface PostgresModuleAsyncOptions<TClient extends PrismaClientLike = PrismaClientLike>
  extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => PostgresModuleOptions<TClient> | Promise<PostgresModuleOptions<TClient>>;
}

const POSTGRES_OPTIONS = Symbol('ARCHINEST_POSTGRES_OPTIONS');

@Module({})
class PostgresClientModule {
  static register(options: PostgresModuleAsyncOptions): DynamicModule {
    return {
      module: PostgresClientModule,
      imports: options.imports ?? [],
      providers: [
        { provide: POSTGRES_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] },
        {
          provide: PrismaService,
          useFactory: (resolved: PostgresModuleOptions) => new PrismaService(resolved.client),
          inject: [POSTGRES_OPTIONS],
        },
        {
          provide: PrismaClientRef,
          useFactory: (service: PrismaService) => service.client,
          inject: [PrismaService],
        },
      ],
      exports: [PrismaService, PrismaClientRef],
    };
  }
}

@Module({})
export class PostgresModule {
  static forRoot<TClient extends PrismaClientLike>(options: PostgresModuleOptions<TClient>): DynamicModule {
    return PostgresModule.forRootAsync({ useFactory: () => options });
  }

  static forRootAsync<TClient extends PrismaClientLike>(options: PostgresModuleAsyncOptions<TClient>): DynamicModule {
    const clientModule = PostgresClientModule.register(options);
    return {
      module: PostgresModule,
      global: true,
      imports: [
        clientModule,
        ClsModule.forRoot({
          global: true,
          middleware: { mount: true },
          plugins: [
            new ClsPluginTransactional({
              imports: [clientModule],
              adapter: new TransactionalAdapterPrisma({
                prismaInjectionToken: PrismaClientRef,
                sqlFlavor: 'postgresql',
              }),
            }),
          ],
        }),
      ],
      providers: [
        PostgresAdapter,
        PostgresAtomicRunner,
        { provide: AtomicRunner, useExisting: PostgresAtomicRunner },
      ],
      exports: [clientModule, PostgresAdapter, AtomicRunner],
    };
  }
}
