import { Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency, Provider } from '@nestjs/common';
import { RedisConfigSection } from '@archinest/core';
import { RedisAdapter } from './adapters/redis.adapter.js';
import type { RedisClientCacheOptions } from './client-cache/client-cache.js';
import { CACHE_OPTIONS, CacheService } from './cache/cache.service.js';
import type { CacheServiceOptions } from './cache/cache.service.js';
import { DistributedLock, LOCK_OPTIONS } from './lock/distributed-lock.js';
import type { DistributedLockOptions } from './lock/distributed-lock.js';
import { RedisMock } from './mocks/redis.mock.js';
import { RedisPort } from './ports/redis.port.js';
import { ClusterPort } from './resources/cluster/cluster.port.js';
import { HashesPort } from './resources/hashes/hashes.port.js';
import { KeysPort } from './resources/keys/keys.port.js';
import { ListsPort } from './resources/lists/lists.port.js';
import { PubsubPort } from './resources/pubsub/pubsub.port.js';
import { SetsPort } from './resources/sets/sets.port.js';
import { SortedSetsPort } from './resources/sorted-sets/sorted-sets.port.js';
import { StringsPort } from './resources/strings/strings.port.js';
import { RATE_LIMIT_INTERCEPTOR_OPTIONS, RateLimitInterceptor } from './rate-limit/rate-limit.interceptor.js';
import type { RateLimitInterceptorOptions } from './rate-limit/rate-limit.interceptor.js';
import { RATE_LIMITER_OPTIONS, RateLimiter } from './rate-limit/rate-limiter.js';
import type { RateLimiterOptions } from './rate-limit/rate-limiter.js';

export interface RedisModuleOptions {
  config: RedisConfigSection;
  clientCache?: RedisClientCacheOptions;
  cache?: CacheServiceOptions;
  lock?: DistributedLockOptions;
  rateLimit?: RateLimiterOptions & RateLimitInterceptorOptions;
}

export interface RedisModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => RedisModuleOptions | Promise<RedisModuleOptions>;
  isGlobal?: boolean;
}

export interface RedisTestingOptions extends Omit<RedisModuleOptions, 'config'> {
  mock?: RedisMock;
  config?: RedisConfigSection;
  isGlobal?: boolean;
}

const REDIS_OPTIONS = Symbol('ARCHINEST_REDIS_OPTIONS');

function optionProviders(): Provider[] {
  return [
    {
      provide: CACHE_OPTIONS,
      useFactory: (options: RedisModuleOptions): CacheServiceOptions => options.cache ?? {},
      inject: [REDIS_OPTIONS],
    },
    {
      provide: LOCK_OPTIONS,
      useFactory: (options: RedisModuleOptions): DistributedLockOptions => options.lock ?? {},
      inject: [REDIS_OPTIONS],
    },
    {
      provide: RATE_LIMITER_OPTIONS,
      useFactory: (options: RedisModuleOptions): RateLimiterOptions => options.rateLimit ?? {},
      inject: [REDIS_OPTIONS],
    },
    {
      provide: RATE_LIMIT_INTERCEPTOR_OPTIONS,
      useFactory: (options: RedisModuleOptions): RateLimitInterceptorOptions => options.rateLimit ?? {},
      inject: [REDIS_OPTIONS],
    },
  ];
}

const RESOURCE_PORTS = [
  [KeysPort, 'keys'],
  [StringsPort, 'strings'],
  [HashesPort, 'hashes'],
  [ListsPort, 'lists'],
  [SetsPort, 'sets'],
  [SortedSetsPort, 'sortedSets'],
  [PubsubPort, 'pubsub'],
  [ClusterPort, 'cluster'],
] as const;

const RESOURCE_TOKENS = RESOURCE_PORTS.map(([port]) => port);

function resourceProviders(): Provider[] {
  return RESOURCE_PORTS.map(([port, property]) => ({
    provide: port,
    useFactory: (redis: RedisPort) => redis[property],
    inject: [RedisPort],
  }));
}

const SERVICES: Provider[] = [CacheService, DistributedLock, RateLimiter, RateLimitInterceptor];
const EXPORTS = [RedisPort, ...RESOURCE_TOKENS, CacheService, DistributedLock, RateLimiter, RateLimitInterceptor];

@Module({})
export class RedisModule {
  static forRoot(options: RedisModuleOptions & { isGlobal?: boolean }): DynamicModule {
    return RedisModule.forRootAsync({ useFactory: () => options, isGlobal: options.isGlobal });
  }

  static forRootAsync(options: RedisModuleAsyncOptions): DynamicModule {
    return {
      module: RedisModule,
      global: options.isGlobal ?? true,
      imports: options.imports ?? [],
      providers: [
        { provide: REDIS_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] },
        {
          provide: RedisAdapter,
          useFactory: (resolved: RedisModuleOptions) => new RedisAdapter(resolved.config, undefined, {
              ...(resolved.clientCache && { clientCache: resolved.clientCache }),
            }),
          inject: [REDIS_OPTIONS],
        },
        { provide: RedisPort, useExisting: RedisAdapter },
        ...resourceProviders(),
        ...optionProviders(),
        ...SERVICES,
      ],
      exports: [RedisAdapter, ...EXPORTS],
    };
  }

  static forTesting(options: RedisTestingOptions = {}): DynamicModule {
    const mock = options.mock ?? new RedisMock({ config: options.config });
    const resolved: RedisModuleOptions = {
      config: options.config ?? mock.config,
      cache: options.cache,
      lock: options.lock,
      rateLimit: options.rateLimit,
    };
    return {
      module: RedisModule,
      global: options.isGlobal ?? true,
      providers: [
        { provide: REDIS_OPTIONS, useValue: resolved },
        { provide: RedisPort, useValue: mock },
        { provide: RedisMock, useValue: mock },
        ...resourceProviders(),
        ...optionProviders(),
        ...SERVICES,
      ],
      exports: [RedisMock, ...EXPORTS],
    };
  }
}
