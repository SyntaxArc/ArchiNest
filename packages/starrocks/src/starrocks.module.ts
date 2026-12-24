import { Module, forwardRef } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import { GLOBAL_CONFIG, normalizeIsolationLevel, readyConfig } from '@archinest/core';
import type { BaseConfig, CountCacheOptions, StarRocksConfigSection } from '@archinest/core';
import { InMemoryTypeOrmModule, TypeOrmModule } from '@archinest/postgres-typeorm';
import type { TypeOrmModuleOptions, TypeOrmRuntimeOptions } from '@archinest/postgres-typeorm';
import { buildStarRocksDataSourceOptions } from './data-source/starrocks.options.js';
import type { MySQLSourceInput } from '@archinest/mysql';

export type StarRocksModuleOptions = Omit<MySQLSourceInput, 'config'> &
  TypeOrmRuntimeOptions & { config?: StarRocksConfigSection };

export interface StarRocksModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  name?: string;
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => StarRocksModuleOptions | Promise<StarRocksModuleOptions>;
}

type ResolvedOptions = StarRocksModuleOptions & { config: StarRocksConfigSection };

function countCacheOf({ config, countCache }: ResolvedOptions): CountCacheOptions | undefined {
  if (countCache !== undefined || !config.COUNT_CACHE.IS_ENABLED) return countCache;
  return { maxSize: config.COUNT_CACHE.MAX_SIZE, ttlSeconds: config.COUNT_CACHE.TTL_SECONDS };
}

export function toTypeOrmOptions(options: ResolvedOptions): TypeOrmModuleOptions {
  const countCache = countCacheOf(options);
  const isolationLevel = options.isolationLevel ?? normalizeIsolationLevel(options.config.ISOLATION_LEVEL);
  return {
    dataSource: buildStarRocksDataSourceOptions(options),
    dialect: 'starrocks',
    countThreshold: options.countThreshold ?? options.config.COUNT_THRESHOLD,
    ...(countCache === undefined ? {} : { countCache }),
    ...(options.maxItems === undefined ? {} : { maxItems: options.maxItems }),
    ...(isolationLevel === undefined ? {} : { sessionIsolationLevel: isolationLevel }),
  };
}

@Module({})
class StarRocksConnectionModule {}

let plainImport: DynamicModule | undefined;

@Module({ imports: [forwardRef(() => (plainImport ??= StarRocksModule.forRoot()))] })
export class StarRocksModule {
  static forRoot(options: StarRocksModuleOptions & { name?: string } = {}): DynamicModule {
    return StarRocksModule.forRootAsync({
      ...(options.name === undefined ? {} : { name: options.name }),
      useFactory: () => options,
    });
  }

  static forRootAsync(options: StarRocksModuleAsyncOptions): DynamicModule {
    const { useFactory, inject = [], ...rest } = options;
    return {
      module: StarRocksConnectionModule,
      imports: [
        TypeOrmModule.forRootAsync({
          ...rest,
          database: 'starrocks',
          inject: [GLOBAL_CONFIG, ...inject],
          useFactory: async (global?: BaseConfig, ...args: unknown[]) => {
            const resolved = await useFactory(...args);
            return toTypeOrmOptions({ ...resolved, config: resolved.config ?? (await readyConfig(global)).STARROCKS });
          },
        }),
      ],
    };
  }

  static forTesting(name?: string): DynamicModule {
    return InMemoryTypeOrmModule.forRoot(name, 'starrocks');
  }
}
