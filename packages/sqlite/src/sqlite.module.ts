import { Module, forwardRef } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import { GLOBAL_CONFIG, SQLiteConfigSection, normalizeIsolationLevel, readyConfig } from '@archinest/core';
import type { BaseConfig, CountCacheOptions } from '@archinest/core';
import { TypeOrmModule, createDataSource } from '@archinest/postgres-typeorm';
import type { TypeOrmModuleOptions, TypeOrmRuntimeOptions } from '@archinest/postgres-typeorm';
import { buildSQLiteDataSourceOptions, sqliteBusyTimeoutMs } from './data-source/sqlite.options.js';
import type { SQLiteSourceInput } from './data-source/sqlite.options.js';
import { serializedDataSource } from './internal/serialized-data-source.js';

export type SQLiteModuleOptions = Omit<SQLiteSourceInput, 'config'> &
  TypeOrmRuntimeOptions & { config?: SQLiteConfigSection };

export interface SQLiteModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  name?: string;
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => SQLiteModuleOptions | Promise<SQLiteModuleOptions>;
}

type ResolvedOptions = SQLiteModuleOptions & { config: SQLiteConfigSection };

function countCacheOf({ config, countCache }: ResolvedOptions): CountCacheOptions | undefined {
  if (countCache !== undefined || !config.COUNT_CACHE.IS_ENABLED) return countCache;
  return { maxSize: config.COUNT_CACHE.MAX_SIZE, ttlSeconds: config.COUNT_CACHE.TTL_SECONDS };
}

export function toTypeOrmOptions(options: ResolvedOptions): TypeOrmModuleOptions {
  const countCache = countCacheOf(options);
  const isolationLevel = options.isolationLevel ?? normalizeIsolationLevel(options.config.ISOLATION_LEVEL);
  const dataSource = createDataSource(buildSQLiteDataSourceOptions(options));
  return {
    dataSource: serializedDataSource(dataSource, sqliteBusyTimeoutMs(options.config)),
    countThreshold: options.countThreshold ?? options.config.COUNT_THRESHOLD,
    ...(countCache === undefined ? {} : { countCache }),
    ...(options.maxItems === undefined ? {} : { maxItems: options.maxItems }),
    ...(isolationLevel === undefined ? {} : { sessionIsolationLevel: isolationLevel }),
  };
}

@Module({})
class SQLiteConnectionModule {}

let plainImport: DynamicModule | undefined;

@Module({ imports: [forwardRef(() => (plainImport ??= SQLiteModule.forRoot()))] })
export class SQLiteModule {
  static forRoot(options: SQLiteModuleOptions & { name?: string } = {}): DynamicModule {
    return SQLiteModule.forRootAsync({
      ...(options.name === undefined ? {} : { name: options.name }),
      useFactory: () => options,
    });
  }

  static forRootAsync(options: SQLiteModuleAsyncOptions): DynamicModule {
    const { useFactory, inject = [], ...rest } = options;
    return {
      module: SQLiteConnectionModule,
      imports: [
        TypeOrmModule.forRootAsync({
          ...rest,
          database: 'sqlite',
          inject: [GLOBAL_CONFIG, ...inject],
          useFactory: async (global?: BaseConfig, ...args: unknown[]) => {
            const resolved = await useFactory(...args);
            return toTypeOrmOptions({ ...resolved, config: resolved.config ?? (await readyConfig(global)).SQLITE });
          },
        }),
      ],
    };
  }

  static forTesting(options: { entities?: SQLiteSourceInput['entities']; name?: string } = {}): DynamicModule {
    const config = Object.assign(new SQLiteConfigSection(), { SYNCHRONIZE: true, FOREIGN_KEYS: true });
    return SQLiteModule.forRoot({
      config,
      ...(options.entities === undefined ? {} : { entities: options.entities }),
      ...(options.name === undefined ? {} : { name: options.name }),
    });
  }
}
