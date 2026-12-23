import { Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import type { CountCacheOptions } from '@archinest/core';
import { InMemoryTypeOrmModule, TypeOrmModule } from '@archinest/postgres-typeorm';
import type { TypeOrmModuleOptions, TypeOrmRuntimeOptions } from '@archinest/postgres-typeorm';
import type { MySQLSourceInput } from '@archinest/mysql';
import { buildStarRocksDataSourceOptions } from './data-source/starrocks.options.js';

export type StarRocksModuleOptions = MySQLSourceInput & TypeOrmRuntimeOptions;

export interface StarRocksModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  name?: string;
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => StarRocksModuleOptions | Promise<StarRocksModuleOptions>;
}

function countCacheOf({ config, countCache }: StarRocksModuleOptions): CountCacheOptions | undefined {
  if (countCache !== undefined || !config.COUNT_CACHE_IS_ENABLED) return countCache;
  return { maxSize: config.COUNT_CACHE_MAX_SIZE, ttlSeconds: config.COUNT_CACHE_TTL_SECONDS };
}

export function toTypeOrmOptions(options: StarRocksModuleOptions): TypeOrmModuleOptions {
  return {
    dataSource: buildStarRocksDataSourceOptions(options),
    dialect: 'starrocks',
    countThreshold: options.countThreshold ?? options.config.COUNT_THRESHOLD,
    ...(countCacheOf(options) === undefined ? {} : { countCache: countCacheOf(options) as CountCacheOptions }),
    ...(options.maxItems === undefined ? {} : { maxItems: options.maxItems }),
    ...(options.isolationLevel === undefined ? {} : { isolationLevel: options.isolationLevel }),
  };
}

@Module({})
export class StarRocksModule {
  static forRoot(options: StarRocksModuleOptions & { name?: string }): DynamicModule {
    return StarRocksModule.forRootAsync({
      ...(options.name === undefined ? {} : { name: options.name }),
      useFactory: () => options,
    });
  }

  static forRootAsync(options: StarRocksModuleAsyncOptions): DynamicModule {
    const { useFactory, ...rest } = options;
    return {
      module: StarRocksModule,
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
