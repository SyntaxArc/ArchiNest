import { Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency, Provider } from '@nestjs/common';
import { RedisAdapter } from './adapters/redis.adapter.js';
import { CACHE_OPTIONS, CacheService } from './cache/cache.service.js';
import type { CacheServiceOptions } from './cache/cache.service.js';
import { RedisConfigSection } from './config/redis.section.js';
import { DistributedLock, LOCK_OPTIONS } from './lock/distributed-lock.js';
import type { DistributedLockOptions } from './lock/distributed-lock.js';
import { RedisMock } from './mocks/redis.mock.js';
import { RedisPort } from './ports/redis.port.js';
import { RATE_LIMIT_INTERCEPTOR_OPTIONS, RateLimitInterceptor } from './rate-limit/rate-limit.interceptor.js';
import type { RateLimitInterceptorOptions } from './rate-limit/rate-limit.interceptor.js';
import { RATE_LIMITER_OPTIONS, RateLimiter } from './rate-limit/rate-limiter.js';
import type { RateLimiterOptions } from './rate-limit/rate-limiter.js';

export interface RedisModuleOptions {
  config: RedisConfigSection;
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

const SERVICES: Provider[] = [CacheService, DistributedLock, RateLimiter, RateLimitInterceptor];
const EXPORTS = [RedisPort, CacheService, DistributedLock, RateLimiter, RateLimitInterceptor];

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
          useFactory: (resolved: RedisModuleOptions) => new RedisAdapter(resolved.config),
          inject: [REDIS_OPTIONS],
        },
        { provide: RedisPort, useExisting: RedisAdapter },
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
        ...optionProviders(),
        ...SERVICES,
      ],
      exports: [RedisMock, ...EXPORTS],
    };
  }
}
