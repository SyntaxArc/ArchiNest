import { Module, forwardRef } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import { GLOBAL_CONFIG, normalizeIsolationLevel, readyConfig } from '@archinest/core';
import type { BaseConfig, CountCacheOptions, MySQLConfigSection } from '@archinest/core';
import { InMemoryTypeOrmModule, TypeOrmModule } from '@archinest/postgres-typeorm';
import type { TypeOrmModuleOptions, TypeOrmRuntimeOptions } from '@archinest/postgres-typeorm';
import { buildMySQLDataSourceOptions } from './data-source/mysql.options.js';
import type { MySQLSourceInput } from './data-source/mysql.options.js';

export type MySQLModuleOptions = Omit<MySQLSourceInput, 'config'> &
  TypeOrmRuntimeOptions & { config?: MySQLConfigSection };

export interface MySQLModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  name?: string;
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => MySQLModuleOptions | Promise<MySQLModuleOptions>;
}

type ResolvedOptions = MySQLModuleOptions & { config: MySQLConfigSection };

function countCacheOf({ config, countCache }: ResolvedOptions): CountCacheOptions | undefined {
  if (countCache !== undefined || !config.COUNT_CACHE.IS_ENABLED) return countCache;
  return { maxSize: config.COUNT_CACHE.MAX_SIZE, ttlSeconds: config.COUNT_CACHE.TTL_SECONDS };
}

export function toTypeOrmOptions(options: ResolvedOptions): TypeOrmModuleOptions {
  const countCache = countCacheOf(options);
  const isolationLevel = options.isolationLevel ?? normalizeIsolationLevel(options.config.ISOLATION_LEVEL);
  return {
    dataSource: buildMySQLDataSourceOptions(options),
    countThreshold: options.countThreshold ?? options.config.COUNT_THRESHOLD,
    ...(countCache === undefined ? {} : { countCache }),
    ...(options.maxItems === undefined ? {} : { maxItems: options.maxItems }),
    ...(isolationLevel === undefined ? {} : { sessionIsolationLevel: isolationLevel }),
  };
}

@Module({})
class MySQLConnectionModule {}

let plainImport: DynamicModule | undefined;

@Module({ imports: [forwardRef(() => (plainImport ??= MySQLModule.forRoot()))] })
export class MySQLModule {
  static forRoot(options: MySQLModuleOptions & { name?: string } = {}): DynamicModule {
    return MySQLModule.forRootAsync({
      ...(options.name === undefined ? {} : { name: options.name }),
      useFactory: () => options,
    });
  }

  static forRootAsync(options: MySQLModuleAsyncOptions): DynamicModule {
    const { useFactory, inject = [], ...rest } = options;
    return {
      module: MySQLConnectionModule,
      imports: [
        TypeOrmModule.forRootAsync({
          ...rest,
          database: 'mysql',
          inject: [GLOBAL_CONFIG, ...inject],
          useFactory: async (global?: BaseConfig, ...args: unknown[]) => {
            const resolved = await useFactory(...args);
            return toTypeOrmOptions({ ...resolved, config: resolved.config ?? (await readyConfig(global)).MYSQL });
          },
        }),
      ],
    };
  }

  static forTesting(name?: string): DynamicModule {
    return InMemoryTypeOrmModule.forRoot(name, 'mysql');
  }
}
