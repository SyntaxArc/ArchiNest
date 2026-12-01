import { Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import { AtomicRunner } from '@archinest/core';
import { ClsPluginTransactional } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { ClsModule } from 'nestjs-cls';
import { DataSource } from 'typeorm';
import type { DataSourceOptions } from 'typeorm';
import type { IsolationLevel } from 'typeorm/driver/types/IsolationLevel.js';
import { TypeOrmAdapter } from './adapters/typeorm.adapter.js';
import { TypeOrmAtomicRunner } from './adapters/typeorm-atomic.runner.js';
import { TypeOrmService } from './adapters/typeorm.service.js';
import { createDataSource, isPostgresSourceInput } from './data-source/data-source.options.js';
import type { PostgresSourceInput } from './data-source/data-source.options.js';
import { TypeOrmAdapterPort } from './ports/typeorm-adapter.port.js';

export interface TypeOrmRuntimeOptions {
  countThreshold?: number;
  maxItems?: number;
  isolationLevel?: IsolationLevel;
}

export interface TypeOrmDataSourceInput {
  dataSource: DataSourceOptions | DataSource;
}

export type TypeOrmModuleOptions = (PostgresSourceInput | TypeOrmDataSourceInput) & TypeOrmRuntimeOptions;

export interface TypeOrmModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => TypeOrmModuleOptions | Promise<TypeOrmModuleOptions>;
}

const TYPEORM_OPTIONS = Symbol('ARCHINEST_TYPEORM_OPTIONS');

function sourceOf(options: TypeOrmModuleOptions): PostgresSourceInput | DataSourceOptions | DataSource {
  return 'dataSource' in options ? options.dataSource : options;
}

function thresholdOf(options: TypeOrmModuleOptions): number | undefined {
  if (options.countThreshold !== undefined) return options.countThreshold;
  return isPostgresSourceInput(options) ? options.config.COUNT_THRESHOLD : undefined;
}

export async function createTypeOrmService(options: TypeOrmModuleOptions): Promise<TypeOrmService> {
  const service = new TypeOrmService(createDataSource(sourceOf(options)), {
    ...(thresholdOf(options) === undefined ? {} : { countThreshold: thresholdOf(options) as number }),
    ...(options.maxItems === undefined ? {} : { maxItems: options.maxItems }),
  });
  await service.connect();
  return service;
}

@Module({})
class TypeOrmClientModule {
  static register(options: TypeOrmModuleAsyncOptions): DynamicModule {
    return {
      module: TypeOrmClientModule,
      imports: options.imports ?? [],
      providers: [
        { provide: TYPEORM_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] },
        {
          provide: TypeOrmService,
          useFactory: (resolved: TypeOrmModuleOptions) => createTypeOrmService(resolved),
          inject: [TYPEORM_OPTIONS],
        },
        {
          provide: DataSource,
          useFactory: (service: TypeOrmService) => service.dataSource,
          inject: [TypeOrmService],
        },
      ],
      exports: [TypeOrmService, DataSource, TYPEORM_OPTIONS],
    };
  }
}

@Module({})
export class TypeOrmModule {
  static forRoot(options: TypeOrmModuleOptions): DynamicModule {
    return TypeOrmModule.forRootAsync({ useFactory: () => options });
  }

  static forRootAsync(options: TypeOrmModuleAsyncOptions): DynamicModule {
    const clientModule = TypeOrmClientModule.register(options);
    return {
      module: TypeOrmModule,
      global: true,
      imports: [
        clientModule,
        ClsModule.forRoot({
          global: true,
          middleware: { mount: true },
          plugins: [
            new ClsPluginTransactional({
              imports: [clientModule],
              adapter: new TransactionalAdapterTypeOrm({ dataSourceToken: DataSource }),
            }),
          ],
        }),
      ],
      providers: [
        TypeOrmAdapter,
        TypeOrmAtomicRunner,
        { provide: TypeOrmAdapterPort, useExisting: TypeOrmAdapter },
        { provide: AtomicRunner, useExisting: TypeOrmAtomicRunner },
      ],
      exports: [clientModule, TypeOrmAdapter, TypeOrmAdapterPort, AtomicRunner],
    };
  }
}
