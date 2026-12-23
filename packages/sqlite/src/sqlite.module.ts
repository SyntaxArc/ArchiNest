import { Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import { SQLiteConfigSection } from '@archinest/core';
import type { CountCacheOptions } from '@archinest/core';
import { TypeOrmModule } from '@archinest/postgres-typeorm';
import type { TypeOrmModuleOptions, TypeOrmRuntimeOptions } from '@archinest/postgres-typeorm';
import { buildSQLiteDataSourceOptions } from './data-source/sqlite.options.js';
import type { SQLiteSourceInput } from './data-source/sqlite.options.js';

export type SQLiteModuleOptions = SQLiteSourceInput & TypeOrmRuntimeOptions;

export interface SQLiteModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  name?: string;
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => SQLiteModuleOptions | Promise<SQLiteModuleOptions>;
}

function countCacheOf({ config, countCache }: SQLiteModuleOptions): CountCacheOptions | undefined {
  if (countCache !== undefined || !config.COUNT_CACHE_IS_ENABLED) return countCache;
  return { maxSize: config.COUNT_CACHE_MAX_SIZE, ttlSeconds: config.COUNT_CACHE_TTL_SECONDS };
}

export function toTypeOrmOptions(options: SQLiteModuleOptions): TypeOrmModuleOptions {
  return {
    dataSource: buildSQLiteDataSourceOptions(options),
    countThreshold: options.countThreshold ?? options.config.COUNT_THRESHOLD,
    ...(countCacheOf(options) === undefined ? {} : { countCache: countCacheOf(options) as CountCacheOptions }),
    ...(options.maxItems === undefined ? {} : { maxItems: options.maxItems }),
    ...(options.isolationLevel === undefined ? {} : { isolationLevel: options.isolationLevel }),
  };
}

@Module({})
export class SQLiteModule {
  static forRoot(options: SQLiteModuleOptions & { name?: string }): DynamicModule {
    return SQLiteModule.forRootAsync({
      ...(options.name === undefined ? {} : { name: options.name }),
      useFactory: () => options,
    });
  }

  static forRootAsync(options: SQLiteModuleAsyncOptions): DynamicModule {
    const { useFactory, ...rest } = options;
    return {
      module: SQLiteModule,
      imports: [
        TypeOrmModule.forRootAsync({
          ...rest,
          useFactory: async (...args: unknown[]) => toTypeOrmOptions(await useFactory(...args)),
        }),
      ],
      exports: [TypeOrmModule],
    };
  }

  static forTesting(options: { entities: SQLiteSourceInput['entities']; name?: string }): DynamicModule {
    const config = Object.assign(new SQLiteConfigSection(), { SYNCHRONIZE: true, FOREIGN_KEYS: true });
    return SQLiteModule.forRoot({
      config,
      ...(options.entities === undefined ? {} : { entities: options.entities }),
      ...(options.name === undefined ? {} : { name: options.name }),
    });
  }
}
