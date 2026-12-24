# @archinest/redis

Redis for ArchiNest applications: a NestJS module and adapter over `ioredis`, a port split per data type with an in-memory mock, typed errors, a health check, cache-aside helpers and decorators, a distributed lock and a rate limiter.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/redis/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/redis/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

## Installation

```bash
npm install @archinest/redis @archinest/core @nestjs/common @nestjs/core reflect-metadata rxjs
```

## Configuration

`RedisConfigSection` comes from `@archinest/core` and is the `REDIS` field of `BaseConfig`, so an application config does not declare it. Environment variables use `REDIS__FIELD`, the same names as ArchiPy's `RedisConfig` apart from the [differences](#differences-from-archipy). All times are in seconds.

```ts
import { BaseConfig, buildConfig } from '@archinest/core';

export class AppConfig extends BaseConfig {}

export const config = buildConfig(AppConfig);
```

```bash
REDIS__HOST=cache.example.com
REDIS__PORT=6379
REDIS__DATABASE=0
REDIS__USERNAME=app
REDIS__PASSWORD=change-me
REDIS__SSL=true
REDIS__SSL_CA_CERTS=/certs/ca.pem
```

Lists are JSON arrays:

```bash
REDIS__MODE=CLUSTER
REDIS__CLUSTER_NODES='["redis-1.example.com:6379","redis-2.example.com:6379"]'
```

| Field | Default | Meaning |
| --- | --- | --- |
| `MODE` | `STANDALONE` | `STANDALONE`, `SENTINEL` or `CLUSTER` |
| `HOST`, `PORT`, `DATABASE` | `localhost`, `6379`, `0` | Server address. `DATABASE` is ignored in cluster mode |
| `REPLICA_HOST` | empty | Standalone read replica. Reads go there, writes to `HOST` |
| `USERNAME`, `PASSWORD` | empty | ACL user and password. Hidden from `JSON.stringify` and `util.inspect` |
| `PROTOCOL` | `3` | RESP version, `2` or `3` |
| `CLIENT_NAME` | empty | Shown in `CLIENT LIST` |
| `CLUSTER_NODES` | empty | `host:port` list, required in cluster mode |
| `CLUSTER_READ_FROM_REPLICAS` | `true` | Reads spread over masters and replicas |
| `CLUSTER_TOPOLOGY_REFRESH_MIN_INTERVAL` | `0` | Least number of seconds between two slot map refreshes |
| `SENTINEL_NODES`, `SENTINEL_SERVICE_NAME` | empty | Required in sentinel mode, nodes are `host:port` |
| `SENTINEL_USERNAME`, `SENTINEL_PASSWORD` | empty | Credentials for the sentinels |
| `SENTINEL_SOCKET_TIMEOUT` | `0.1` | Seconds |
| `SSL`, `SSL_CA_CERTS`, `SSL_CERTFILE`, `SSL_KEYFILE`, `SSL_CHECK_HOSTNAME` | off, empty, empty, empty, `true` | TLS and mTLS. Certificate and key must be set together and need `SSL=true`. Also applies to sentinel nodes |
| `SOCKET_CONNECT_TIMEOUT`, `SOCKET_TIMEOUT` | `5`, `5` | Seconds. The second is the per command timeout |
| `RETRY_ATTEMPTS` | `0` | `0` keeps the ioredis defaults. Above zero sets the retries a queued command survives and a capped exponential reconnect backoff |
| `RETRY_BACKOFF_BASE`, `RETRY_BACKOFF_CAP` | `0.008`, `0.512` | Seconds, used once `RETRY_ATTEMPTS` is set |
| `ENABLE_OFFLINE_QUEUE` | `true` | Queue commands while reconnecting |
| `ENABLE_AUTO_PIPELINING` | `false` | ioredis auto pipelining |
| `LAZY_CONNECT` | `false` | When false the module connects during init and fails startup if the server is unreachable |

`validate()` runs inside `buildConfig`, so a bad port, a cluster without nodes, a lone certificate or an unknown mode fail startup with one `ConfigError` listing every problem.

## Module wiring

`src/redis-setup.ts`

```ts
import { RedisModule } from '@archinest/redis';

export const redisModule = RedisModule.forRoot({
  config: config.REDIS,
  cache: { keyPrefix: 'orders:', defaultTtlSeconds: 300 },
  lock: { keyPrefix: 'orders:lock:' },
  rateLimit: { keyPrefix: 'ratelimit', failClosed: false, trustedProxies: ['10.0.0.1'] },
});
```

Use `forRootAsync({ inject, useFactory })` when the configuration is a provider.

The module is global unless you pass `isGlobal: false`. It provides `RedisAdapter`, `RedisPort` (the same adapter), one token per resource (`KeysPort`, `StringsPort`, `HashesPort`, `ListsPort`, `SetsPort`, `SortedSetsPort`, `PubsubPort`, `ClusterPort`, each the matching property of `RedisPort`), `CacheService`, `DistributedLock`, `RateLimiter` and `RateLimitInterceptor`. Streams and arrays have no token of their own: use `redis.streams` and `redis.arrays`. The adapter connects on init and closes on shutdown.

## Usage

Depend on the port, not the adapter. A class that needs one area can inject only that resource port.

```ts
import { Injectable } from '@nestjs/common';
import { RedisPort, StringsPort } from '@archinest/redis';

@Injectable()
export class UserRedisAdapter {
  constructor(private readonly redis: RedisPort) {}

  async remember(id: string, name: string): Promise<void> {
    await this.redis.hashes.hset(`user:${id}`, { name });
    await this.redis.keys.expire(`user:${id}`, 3600);
  }
}

@Injectable()
export class Counters {
  constructor(private readonly strings: StringsPort) {}

  hit(page: string): Promise<number> {
    return this.strings.incrBy(`hits:${page}`);
  }
}
```

## RedisPort

`RedisPort` is an abstract class used as the injection token. It has one property per data type, each an abstract class, and the connection level methods. `RedisAdapter` and `RedisMock` both implement it. Method names are the Redis command names.

| Property | Methods |
| --- | --- |
| `keys` | `exists`, `delete`, `unlink`, `keys`, `type`, `ttl`, `pttl`, `expire`, `pexpire`, `persist`, `scan`, `scanIter`, and the compare and act pair `deleteIfEquals`, `pexpireIfEquals` |
| `strings` | `get`, `set` (`ex`, `px`, `exat`, `pxat`, `nx`, `xx`, `keepTtl`), `getSet`, `getDel`, `mget`, `mset`, `append`, `incrBy`, `decrBy`, `incrByFloat`, `increx` |
| `hashes` | `hset` (field or mapping), `hget`, `hmget`, `hgetall`, `hdel`, `hexists`, `hkeys`, `hvals`, `hlen`, `hincrBy` |
| `lists` | `llen`, `lpush`, `rpush`, `lpop`, `rpop` (optional count), `lrange`, `lrem`, `lset` |
| `sets` | `sadd`, `srem`, `scard`, `sismember`, `smembers`, `spop`, `sunion`, `sscan`, `sscanIter` |
| `sortedSets` | `zadd` (`nx`, `xx`, `gt`, `lt`, `ch`), `zincrby`, `zcard`, `zcount`, `zscore`, `zrank`, `zrem`, `zpopmin`, `zpopmax`, `zrange`, `zrevrange`, `zrangebyscore`, `zunion`, `zinter`. `withScores: true` returns `{ member, score }` |
| `streams` | `xadd`, `xlen`, `xrange`, `xrevrange`, `xtrim`, `xdel`, `xread`, `xreadgroup`, `xgroupCreate`, `xgroupDestroy`, `xack`, `xpending`, `xpendingRange`, `xclaim`, `xautoclaim` |
| `pubsub` | `publish`, `spublish`, `pubsubChannels`, `subscribe`, `psubscribe`, `ssubscribe` (shard channels). Subscriptions return `{ unsubscribe() }` and use a dedicated connection |
| `arrays` | `arset`, `arget`, `arlen`, `ardel`, `arring` |
| `cluster` | `clusterInfo`, `clusterNodes`, `clusterSlots`, `clusterKeySlot`, `clusterCountKeysInSlot`, `clusterGetKeysInSlot`. They return `null` outside cluster mode |
| on `RedisPort` | `ping`, `check`, `close`, `searchIndex`, `listSearchIndexes`, `flushDb`, `configSet`, `configGet`, and `getPipeline(transaction = true)`, which returns a chainable pipeline with `exec()`, and the node backup commands `backupStart`, `backupStatus`, `backupList`, `backupSeal`, `backupAbort`, `backupCleanup` (refused in cluster mode) |

`RedisAdapter` also exposes `client`, `readOnlyClient`, `config` and `connect()`. In cluster mode `keys.delete`, `keys.unlink`, `keys.exists`, `strings.mget` and `strings.mset` split their keys per slot, `keys.scanIter` and `keys.keys` visit every master, and `keys.scan` is rejected because a cursor belongs to one node.

`searchIndex(name)` gives the RediSearch handle: index management, hash and JSON documents, `search`, `hybridSearch(query, params)` for `FT.HYBRID`, `aggregate` and aliases. The server needs the search module, and JSON documents need RedisJSON.

`new RedisAdapter(config, mapper, { clientCache: {} })`, or the `clientCache` module option, caches read replies in process and drops an entry when the server reports a write. It works in standalone and cluster mode with RESP3. Sentinel mode or protocol 2 throws `ConfigurationError` at startup. `maxSize` defaults to 10000 replies, and `cachePredicate(command, keys)` limits which reads are cached.

In cluster mode a transaction cannot span slots, so give related keys a common hash tag such as `{user:7}:cart`. `keySlot(key)` returns the slot of a key.

## Errors

Driver errors become `CacheError` subclasses, with the original error as `cause`. The classes live in `@archinest/core`; this package does not re-export them.

| Class | Code | Status | Raised for |
| --- | --- | --- | --- |
| `CacheError` | `CACHE_ERROR` | 500 | Any other server reply or driver failure |
| `CacheUnavailableError` | `CACHE_UNAVAILABLE` | 503 | Refused or dropped connection, `LOADING`, `READONLY`, `CLUSTERDOWN`, exhausted retries |
| `CacheTimeoutError` | `CACHE_TIMEOUT` | 504 | Command or connect timeout |
| `CacheAuthenticationError` | `CACHE_AUTH_FAILED` | 500 | `NOAUTH`, `WRONGPASS`, `NOPERM` |
| `CacheWrongTypeError` | `CACHE_WRONG_TYPE` | 500 | `WRONGTYPE` |
| `ResourceLockedError` | `RESOURCE_LOCKED` | 409 | Lock held by another owner |
| `RateLimitExceededError` | `RATE_LIMIT_EXCEEDED` | 429 | Limit spent, carries `retryAfterSeconds` |

`DomainExceptionFilter` hides the message and details of 5xx errors, so Redis hosts never reach a client.

## Health

```ts
import { Injectable } from '@nestjs/common';
import { RedisPort } from '@archinest/redis';

@Injectable()
export class RedisHealth {
  constructor(private readonly redis: RedisPort) {}

  check() {
    return this.redis.check('redis');
  }
}
```

```json
{ "redis": { "status": "up", "mode": "STANDALONE", "latencyMs": 1 } }
```

`check()` never throws. A failure returns `{ status: 'down', mode, message, code }` with the mapped error's code and its generic message, no host names. The shape feeds a Terminus `HealthIndicatorFunction` directly.

## Cache-aside

`CacheService` stores JSON. A miss is `undefined`, a stored `null` is `null`.

```ts
import { Injectable } from '@nestjs/common';
import { CacheService } from '@archinest/redis';

@Injectable()
export class PriceLogic {
  constructor(private readonly cache: CacheService) {}

  price(sku: string): Promise<number> {
    return this.cache.getOrSet(this.cache.key('price', sku), async () => 100, { ttlSeconds: 60 });
  }
}
```

`getOrSet` shares one load between concurrent callers in the process, does not cache failures or `undefined`, caches `null` unless `cacheNull: false`, and honours `shouldCache`. Module `cache` options: `keyPrefix`, `defaultTtlSeconds` (default `300`, `null` for no expiry), `ttlJitterRatio` to spread expiry, `serializer`, `keys`, and `failOpen` (default on): when Redis is down, reads and writes log a warning and fall through to the loader. Evictions (`delete`, `deleteByPattern`) always throw so stale data is not hidden. `deleteByPattern` scans and unlinks in batches of 500.

Key builders keep keys stable. Objects hash independent of property order, long strings hash, dates are ISO.

```ts
import { buildCacheKey, cacheKeyBuilder } from '@archinest/redis';

const userKey = cacheKeyBuilder('user');
console.log(userKey(42));
console.log(buildCacheKey('search', [{ page: 1, sort: 'name' }]));
```

### Decorators

They work on any provider and need `RedisModule` to be imported.

```ts
import { Injectable } from '@nestjs/common';
import { CacheEvict, CachePut, Cacheable } from '@archinest/redis';

@Injectable()
export class UserRepository {
  private readonly names = new Map<number, string>();

  @Cacheable({ namespace: 'user', ttlSeconds: 60 })
  async findName(id: number): Promise<string | null> {
    return this.names.get(id) ?? null;
  }

  @CachePut<[number, string]>({ namespace: 'user', key: (id) => id })
  async rename(id: number, name: string): Promise<string> {
    this.names.set(id, name);
    return name;
  }

  @CacheEvict({ namespace: 'user' })
  async remove(id: number): Promise<void> {
    this.names.delete(id);
  }

  @CacheEvict({ namespace: 'user', allEntries: true })
  async purge(): Promise<void> {
    this.names.clear();
  }
}
```

| Decorator | Options |
| --- | --- |
| `@Cacheable` | `namespace` (default `Class.method`), `key(...args)`, `ttlSeconds` (number, `null`, or a function resolved once), `condition(...args)`, `unless(result)`, `cacheNull` |
| `@CachePut` | Same as `@Cacheable`. Always runs the method, then stores the result |
| `@CacheEvict` | `namespace`, `key(...args)`, `resultKey(result)`, `pattern` (string or function), `allEntries`, `beforeInvocation`, `condition` |

Without a `key`, the arguments form the key. A matching `namespace` and `key` on a read and a write method is how they find the same entry. Eviction runs after the call unless `beforeInvocation` is set, so a failed write keeps the cached value. Inside a transaction, put `@CacheEvict` above `@Transactional()` so that eviction runs after the transaction has ended.

For an in-process cache without Redis, `@archinest/core` exports `@TtlCache({ ttlSeconds, maxSize, perInstance, copyResults })`, an LRU with TTL that mirrors ArchiPy's `ttl_cache`. Exceptions are not cached, `undefined` is, arguments that cannot be keyed bypass the cache, and async methods cache the awaited value. `clearTtlCache(instance, 'method')` empties it.

## Distributed lock

```ts
import { Injectable } from '@nestjs/common';
import { DistributedLock, WithLock } from '@archinest/redis';

@Injectable()
export class InvoiceLogic {
  constructor(private readonly lock: DistributedLock) {}

  async send(id: number): Promise<void> {
    const handle = await this.lock.acquire(`invoice:${id}`, { ttlMs: 30_000, waitMs: 2_000 });
    try {
      console.log(`sending ${id}`);
    } finally {
      await handle.release();
    }
  }

  archive(id: number): Promise<number> {
    return this.lock.withLock(`invoice:${id}`, async () => id, { waitMs: 2_000 });
  }

  @WithLock<[number]>({ key: (id) => `invoice:${id}`, waitMs: 2_000 })
  async settle(id: number): Promise<number> {
    return id;
  }
}
```

A lock is `SET key token NX PX ttl`. Release and extend compare the token on the server, so a lease that expired cannot release its successor's lock. The default lease is 30 seconds. `acquire` and `withLock` throw `ResourceLockedError` when the lock stays taken for `waitMs` (default 0), retrying with jitter until then. `tryAcquire` returns `null` instead. A failed release inside `withLock` is logged, not thrown, since the lease expires on its own. Pick a TTL longer than the work, or call `handle.extend()`. This is a single-instance lock, not Redlock.

## Rate limiting

Fixed windows on `INCREX` semantics, the primitive ArchiPy's rate limiter uses: the counter is bounded by the limit and its expiry is set once, when the window starts.

```ts
import { Injectable } from '@nestjs/common';
import { RateLimitExceededError } from '@archinest/core';
import { RateLimiter, perMinute, perSecond } from '@archinest/redis';

@Injectable()
export class SearchQuota {
  constructor(private readonly limiter: RateLimiter) {}

  async charge(userId: string): Promise<void> {
    const result = await this.limiter.consume(`user:${userId}`, [perSecond(5), perMinute(100)], { scope: 'search' });
    if (!result.allowed) throw new RateLimitExceededError({ retryAfterSeconds: result.retryAfterSeconds });
  }
}
```

`rateLimitWindow({ calls, seconds, minutes, ... })`, `perSecond`, `perMinute`, `perHour` and `perDay` build windows. Stacked windows are checked in order, the first spent one rejects the call, and otherwise the tightest is reported. `cost` charges more than one unit. `failClosed` (default off) decides whether a Redis outage blocks or allows.

For HTTP, bind the interceptor and declare limits.

```ts
import { Controller, Get, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { RateLimit, RateLimitInterceptor, SkipRateLimit, perMinute, perSecond } from '@archinest/redis';

@Controller('search')
@RateLimit(perMinute(60))
export class SearchController {
  @Get()
  @RateLimit([perSecond(2), perMinute(30)], { scope: 'search' })
  search(): string[] {
    return [];
  }

  @Get('health')
  @SkipRateLimit()
  health(): string {
    return 'ok';
  }
}

@Module({
  imports: [redisModule],
  controllers: [SearchController],
  providers: [{ provide: APP_INTERCEPTOR, useExisting: RateLimitInterceptor }],
})
export class AppModule {}
```

The caller is `user:<id>` from `request.user.id|sub|userId`, otherwise `ip:<address>`. `x-forwarded-for` is honoured only when the socket address is listed in `trustedProxies`. Pass `identify` to `@RateLimit` to override. Responses carry `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` and, on rejection, `Retry-After`; set `headers: false` to omit them. A rejection throws `RateLimitExceededError`, which `DomainExceptionFilter` renders as 429. Interceptor options go in the module's `rateLimit`: `defaultWindows`, `skipPaths`, `trustedProxies`, `headers`.

## Testing

`RedisModule.forTesting()` provides a `RedisMock` as `RedisPort`, with the resource ports and services on top of it. It does not provide `RedisAdapter`. Pass `mock` to use your own instance.

```ts
import { Test } from '@nestjs/testing';
import { RedisMock, RedisModule } from '@archinest/redis';

const mock = new RedisMock();
const moduleRef = await Test.createTestingModule({
  imports: [RedisModule.forTesting({ mock })],
  providers: [UserRepository],
}).compile();

await moduleRef.get(UserRepository).rename(1, 'Ada');
await mock.strings.set('otp', '1234', { ex: 60 });
mock.advanceTime(60_000);
console.log(await mock.strings.get('otp'));
await moduleRef.close();
```

`RedisMock` keeps data in memory, honours TTLs against an injectable clock (`new RedisMock({ now })`, `advanceTime(ms)`), delivers pub/sub synchronously, throws the same typed errors and serves fake cluster metadata when its config says `CLUSTER`. It has no search and no node backup commands.

## Differences from ArchiPy

| ArchiPy | ArchiNest |
| --- | --- |
| `MASTER_HOST`, `SLAVE_HOST` | `HOST`, `REPLICA_HOST` |
| Unset values are `None` | Empty string or `0` |
| `MAX_CONNECTIONS` | None. ioredis multiplexes one connection per client, a cluster opens one per node, each subscription opens its own |
| `HEALTH_CHECK_INTERVAL`, `SOCKET_KEEPALIVE`, `RETRY_ON_TIMEOUT`, `CLUSTER_REQUIRE_FULL_COVERAGE` | Not available in ioredis |
| `decode_responses` | Always strings |
| `RedisMock` over fakeredis | `RedisMock` written for this package, no extra dependency |
| `increx` needs Redis 8.8 | A Lua script with the same arguments, works on Redis 6.0 and later |
| Sync and async adapter pairs | One async adapter |

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
