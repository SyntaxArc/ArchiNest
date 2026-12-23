import { Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import type { CountCacheOptions } from '@archinest/core';
import { InMemoryTypeOrmModule, TypeOrmModule } from '@archinest/postgres-typeorm';
import type { TypeOrmModuleOptions, TypeOrmRuntimeOptions } from '@archinest/postgres-typeorm';
import { buildMySQLDataSourceOptions } from './data-source/mysql.options.js';
import type { MySQLSourceInput } from './data-source/mysql.options.js';

export type MySQLModuleOptions = MySQLSourceInput & TypeOrmRuntimeOptions;

export interface MySQLModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  name?: string;
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => MySQLModuleOptions | Promise<MySQLModuleOptions>;
}

function countCacheOf({ config, countCache }: MySQLModuleOptions): CountCacheOptions | undefined {
  if (countCache !== undefined || !config.COUNT_CACHE_IS_ENABLED) return countCache;
  return { maxSize: config.COUNT_CACHE_MAX_SIZE, ttlSeconds: config.COUNT_CACHE_TTL_SECONDS };
}

export function toTypeOrmOptions(options: MySQLModuleOptions): TypeOrmModuleOptions {
  return {
    dataSource: buildMySQLDataSourceOptions(options),
    countThreshold: options.countThreshold ?? options.config.COUNT_THRESHOLD,
    ...(countCacheOf(options) === undefined ? {} : { countCache: countCacheOf(options) as CountCacheOptions }),
    ...(options.maxItems === undefined ? {} : { maxItems: options.maxItems }),
    ...(options.isolationLevel === undefined ? {} : { isolationLevel: options.isolationLevel }),
  };
}

@Module({})
export class MySQLModule {
  static forRoot(options: MySQLModuleOptions & { name?: string }): DynamicModule {
    return MySQLModule.forRootAsync({
      ...(options.name === undefined ? {} : { name: options.name }),
      useFactory: () => options,
    });
  }

  static forRootAsync(options: MySQLModuleAsyncOptions): DynamicModule {
    const { useFactory, ...rest } = options;
    return {
      module: MySQLModule,
      imports: [
        TypeOrmModule.forRootAsync({
          ...rest,
          useFactory: async (...args: unknown[]) => toTypeOrmOptions(await useFactory(...args)),
        }),
      ],
      exports: [TypeOrmModule],
    };
  }

  static forTesting(): DynamicModule {
    return InMemoryTypeOrmModule.forRoot();
  }
}
