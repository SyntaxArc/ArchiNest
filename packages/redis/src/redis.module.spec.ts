import 'reflect-metadata';
import { Injectable, Module } from '@nestjs/common';
import { BaseConfig, RedisConfigSection, buildConfig } from '@archinest/core';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { RedisAdapter } from './adapters/redis.adapter.js';
import { CacheService } from './cache/cache.service.js';
import { DistributedLock } from './lock/distributed-lock.js';
import { RedisMock } from './mocks/redis.mock.js';
import { RedisPort } from './ports/redis.port.js';
import { RateLimitInterceptor } from './rate-limit/rate-limit.interceptor.js';
import { RateLimiter } from './rate-limit/rate-limiter.js';
import { RedisModule } from './redis.module.js';
import { ClusterPort } from './resources/cluster/cluster.port.js';
import { HashesPort } from './resources/hashes/hashes.port.js';
import { KeysPort } from './resources/keys/keys.port.js';
import { ListsPort } from './resources/lists/lists.port.js';
import { PubsubPort } from './resources/pubsub/pubsub.port.js';
import { SetsPort } from './resources/sets/sets.port.js';
import { SortedSetsPort } from './resources/sorted-sets/sorted-sets.port.js';
import { StringsPort } from './resources/strings/strings.port.js';

class AppConfig extends BaseConfig {}

function lazyConfig(): RedisConfigSection {
  const config = new RedisConfigSection();
  config.LAZY_CONNECT = true;
  return config;
}

@Injectable()
class Consumer {
  constructor(
    readonly redis: RedisPort,
    readonly cache: CacheService,
  ) {}
}

@Module({ providers: [Consumer], exports: [Consumer] })
class ConsumerModule {}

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

describe('RedisModule.forRoot', () => {
  it('provides the adapter under the RedisPort token and the services built on it', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [RedisModule.forRoot({ config: lazyConfig() }), ConsumerModule],
    }).compile();

    const adapter = moduleRef.get(RedisAdapter);
    expect(moduleRef.get(RedisPort)).toBe(adapter);
    expect(moduleRef.get(Consumer).redis).toBe(adapter);
    expect(moduleRef.get(CacheService)).toBeInstanceOf(CacheService);
    expect(moduleRef.get(DistributedLock)).toBeInstanceOf(DistributedLock);
    expect(moduleRef.get(RateLimiter)).toBeInstanceOf(RateLimiter);
    expect(moduleRef.get(RateLimitInterceptor)).toBeInstanceOf(RateLimitInterceptor);
    await moduleRef.close();
  });

  it('is global so feature modules need no import', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [RedisModule.forRoot({ config: lazyConfig() }), ConsumerModule],
    }).compile();

    expect(moduleRef.get(Consumer, { strict: false }).cache).toBeInstanceOf(CacheService);
    await moduleRef.close();
  });

  it('passes service options through', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        RedisModule.forRoot({
          config: lazyConfig(),
          cache: { keyPrefix: 'svc:' },
          lock: { keyPrefix: 'mx:' },
          rateLimit: { keyPrefix: 'rl' },
        }),
      ],
    }).compile();
    const adapter = moduleRef.get(RedisAdapter);
    const writer: string[] = [];
    Object.assign(adapter.client, {
      call: async (command: string, key: string) => {
        writer.push(`${command}:${key}`);
        return 'OK';
      },
    });

    await moduleRef.get(CacheService).set('k', 1);
    await moduleRef.get(DistributedLock).tryAcquire('x');

    expect(writer).toEqual(['SET:svc:k', 'SET:mx:x']);
    await moduleRef.close();
  });

  it('does not connect on module init when LAZY_CONNECT is set', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [RedisModule.forRoot({ config: lazyConfig() })],
    }).compile();
    await moduleRef.init();

    expect(moduleRef.get(RedisAdapter).client.status).toBe('wait');
    await moduleRef.close();
  });

  it('fails fast at startup when the server is unreachable and LAZY_CONNECT is off', async () => {
    const config = new RedisConfigSection();
    config.PORT = 1;
    const moduleRef = await Test.createTestingModule({ imports: [RedisModule.forRoot({ config })] }).compile();

    await expect(moduleRef.init()).rejects.toMatchObject({ code: 'CACHE_UNAVAILABLE' });
    await moduleRef.close();
  });

  it('closes its connections on shutdown', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [RedisModule.forRoot({ config: lazyConfig() })],
    }).compile();
    const adapter = moduleRef.get(RedisAdapter);
    let closed = 0;
    adapter.close = async () => {
      closed += 1;
    };

    await moduleRef.get(RedisAdapter).onApplicationShutdown();

    expect(closed).toBe(1);
    await moduleRef.close();
  });
});

describe('RedisModule.forRootAsync', () => {
  it('builds the adapter from the application config class', async () => {
    @Module({
      providers: [{ provide: AppConfig, useFactory: () => buildConfig(AppConfig, { REDIS__HOST: 'cache.internal', REDIS__LAZY_CONNECT: 'true', REDIS__PORT: '6390' }) }],
      exports: [AppConfig],
    })
    class ConfigModule {}

    const moduleRef = await Test.createTestingModule({
      imports: [
        RedisModule.forRootAsync({
          imports: [ConfigModule],
          inject: [AppConfig],
          useFactory: (config: AppConfig) => ({ config: config.REDIS, cache: { defaultTtlSeconds: 30 } }),
        }),
      ],
    }).compile();

    const adapter = moduleRef.get(RedisAdapter);
    expect(adapter.config.HOST).toBe('cache.internal');
    expect(adapter.config.PORT).toBe(6390);
    expect((adapter.client as unknown as { options: { host: string } }).options.host).toBe('cache.internal');
    await moduleRef.close();
  });

  it('can be scoped to the importing module', async () => {
    @Module({
      imports: [RedisModule.forRootAsync({ useFactory: () => ({ config: lazyConfig() }), isGlobal: false })],
      providers: [Consumer],
      exports: [Consumer],
    })
    class ScopedModule {}

    const moduleRef = await Test.createTestingModule({ imports: [ScopedModule] }).compile();

    expect(moduleRef.get(Consumer, { strict: false }).redis).toBeInstanceOf(RedisAdapter);
    await moduleRef.close();
  });
});

describe('RedisModule.forTesting', () => {
  it('swaps the adapter for an in-memory mock', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [RedisModule.forTesting(), ConsumerModule],
    }).compile();

    const consumer = moduleRef.get(Consumer);
    expect(consumer.redis).toBeInstanceOf(RedisMock);
    await consumer.cache.set('k', { a: 1 });
    expect(await consumer.cache.get('k')).toEqual({ a: 1 });
    expect(moduleRef.get(RedisMock)).toBe(consumer.redis);
  });

  it('accepts a prepared mock and service options', async () => {
    const mock = new RedisMock();
    await mock.strings.set('seed', 'value');
    const moduleRef = await Test.createTestingModule({
      imports: [RedisModule.forTesting({ mock, cache: { keyPrefix: 'p:' } }), ConsumerModule],
    }).compile();

    expect(await moduleRef.get(RedisPort).strings.get('seed')).toBe('value');
    await moduleRef.get(CacheService).set('k', 1);
    expect(await mock.strings.get('p:k')).toBe('1');
  });
});

describe('RedisModule resource ports', () => {
  const variants = [
    ['forRoot', () => RedisModule.forRoot({ config: lazyConfig() })],
    ['forRootAsync', () => RedisModule.forRootAsync({ useFactory: () => ({ config: lazyConfig() }) })],
    ['forTesting', () => RedisModule.forTesting()],
  ] as const;

  for (const [name, build] of variants) {
    it(`${name} resolves every resource port to the matching property of RedisPort`, async () => {
      const moduleRef = await Test.createTestingModule({ imports: [build()] }).compile();
      const redis = moduleRef.get(RedisPort);

      for (const [token, property] of RESOURCE_PORTS) {
        expect(moduleRef.get(token)).toBe(redis[property]);
      }
      await moduleRef.close();
    });
  }

  it('lets a feature depend on one resource port only', async () => {
    @Injectable()
    class OnlyStrings {
      constructor(readonly strings: StringsPort) {}
    }

    const moduleRef = await Test.createTestingModule({
      imports: [RedisModule.forTesting()],
      providers: [OnlyStrings],
    }).compile();

    await moduleRef.get(OnlyStrings).strings.set('k', 'v');
    expect(await moduleRef.get(RedisMock).strings.get('k')).toBe('v');
  });
});
