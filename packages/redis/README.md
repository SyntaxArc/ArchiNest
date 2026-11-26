# @archinest/redis

Redis extra for ArchiNest. It mirrors ArchiPy's Redis adapter and cache helpers: a config section, an adapter over `ioredis`, a port with an in-memory mock, error mapping, a health check, cache-aside helpers with decorators, a distributed lock and a rate limiter.

```
npm install @archinest/redis ioredis
```

Node 22, NestJS 12, `ioredis` 6.

## Configuration

`RedisConfigSection` is a field of the application config. Environment variables use `REDIS__FIELD`, the same names as ArchiPy's `RedisConfig` with the differences listed below.

```ts
import { BaseConfig } from '@archinest/core';
import { RedisConfigSection } from '@archinest/redis';

export class AppConfig extends BaseConfig {
  REDIS = new RedisConfigSection();
}
```

```
REDIS__HOST=cache.internal
REDIS__PORT=6379
REDIS__DATABASE=0
REDIS__USERNAME=app
REDIS__PASSWORD=secret
REDIS__SSL=true
REDIS__SSL_CA_CERTS=/certs/ca.pem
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

## Module

```ts
RedisModule.forRoot({ config: new RedisConfigSection() });

RedisModule.forRootAsync({
  inject: [AppConfig],
  useFactory: (config: AppConfig) => ({
    config: config.REDIS,
    cache: { keyPrefix: 'orders:', defaultTtlSeconds: 300 },
    lock: { keyPrefix: 'lock:' },
    rateLimit: { keyPrefix: 'ratelimit', failClosed: false, trustedProxies: ['10.0.0.1'] },
  }),
});

RedisModule.forTesting();
```

The module is global. It provides `RedisAdapter`, `RedisPort` (the same adapter), `CacheService`, `DistributedLock`, `RateLimiter` and `RateLimitInterceptor`. `isGlobal: false` scopes it. The adapter connects on init and closes on shutdown.

Depend on the port, not the adapter.

```ts
@Injectable()
export class UserRedisAdapter {
  constructor(private readonly redis: RedisPort) {}

  async remember(id: string, name: string): Promise<void> {
    await this.redis.hset(`user:${id}`, { name });
    await this.redis.expire(`user:${id}`, 3600);
  }
}
```

## RedisPort and RedisMock

`RedisPort` is an abstract class used as the injection token. `RedisAdapter` and `RedisMock` both implement it, and the same contract suite runs against both.

| Area | Methods |
| --- | --- |
| Strings and keys | `get`, `set` (`ex`, `px`, `exat`, `pxat`, `nx`, `xx`, `keepTtl`), `getSet`, `getDel`, `mget`, `mset`, `append`, `exists`, `delete`, `unlink`, `keys`, `type`, `ttl`, `pttl`, `expire`, `pexpire`, `persist`, `incrBy`, `decrBy`, `incrByFloat`, `increx`, `scan`, `scanIter` |
| Compare and act | `deleteIfEquals`, `pexpireIfEquals` |
| Hashes | `hset` (field or mapping), `hget`, `hmget`, `hgetall`, `hdel`, `hexists`, `hkeys`, `hvals`, `hlen`, `hincrBy` |
| Lists | `llen`, `lpush`, `rpush`, `lpop`, `rpop` (optional count), `lrange`, `lrem`, `lset` |
| Sets | `sadd`, `srem`, `scard`, `sismember`, `smembers`, `spop`, `sunion`, `sscan`, `sscanIter` |
| Sorted sets | `zadd` (`nx`, `xx`, `gt`, `lt`, `ch`), `zincrby`, `zcard`, `zcount`, `zscore`, `zrank`, `zrem`, `zpopmin`, `zpopmax`, `zrange`, `zrevrange`, `zrangebyscore`, `zunion`, `zinter`. `withScores: true` returns `{ member, score }` |
| Pub/sub | `publish`, `pubsubChannels`, `subscribe`, `psubscribe`. Subscriptions return `{ unsubscribe() }` and use a dedicated connection |
| Pipelines | `getPipeline(transaction = true)` returns a chainable pipeline with `exec()` |
| Cluster | `clusterInfo`, `clusterNodes`, `clusterSlots`, `clusterKeySlot`, `clusterCountKeysInSlot`, `clusterGetKeysInSlot`. They return `null` outside cluster mode |
| Connection | `ping`, `check`, `close`, `flushDb`, `configSet`, `configGet` |

`RedisAdapter` also exposes `client`, `readOnlyClient`, `config` and `connect()`. In cluster mode `delete`, `unlink`, `exists`, `mget` and `mset` split their keys per slot, `scanIter` and `keys` visit every master, and `scan` is rejected because a cursor belongs to one node.

```ts
const mock = new RedisMock();
await mock.set('k', 'v', { ex: 10 });
mock.advanceTime(10_000);
expect(await mock.get('k')).toBeNull();
```

`RedisMock` keeps data in memory, honours TTLs against an injectable clock (`new RedisMock({ now })`, `advanceTime(ms)`), delivers pub/sub synchronously, throws the same typed errors and serves fake cluster metadata when its config says `CLUSTER`.

```ts
const moduleRef = await Test.createTestingModule({
  imports: [RedisModule.forTesting()],
  providers: [UserRepository],
}).compile();
```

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

`DomainExceptionFilter` hides the message and details of 5xx errors, so Redis hosts never reach a client. `toCacheError(error)` is exported for custom adapters.

## Health

```ts
const health = await redis.check('redis');
```

```json
{ "redis": { "status": "up", "mode": "STANDALONE", "latencyMs": 1 } }
```

`check()` never throws. A failure returns `{ status: 'down', message, code }` with the mapped error's code and its generic message, no host names. The shape feeds a Terminus `HealthIndicatorFunction` directly.

## Cache-aside

`CacheService` stores JSON. A miss is `undefined`, a stored `null` is `null`.

```ts
const user = await cache.getOrSet(cache.key('user', id), () => this.repository.find(id), { ttlSeconds: 60 });
```

`getOrSet` shares one load between concurrent callers in the process, does not cache failures or `undefined`, caches `null` unless `cacheNull: false`, and honours `shouldCache`. Options: `keyPrefix`, `defaultTtlSeconds` (`null` for no expiry), `ttlJitterRatio` to spread expiry, `serializer`, `keys`, and `failOpen` (default on): when Redis is down, reads and writes log a warning and fall through to the loader. Evictions (`delete`, `deleteByPattern`) always throw so stale data is not hidden. `deleteByPattern` scans and unlinks in batches of 500.

Key builders keep keys stable. Objects hash independent of property order, long strings hash, dates are ISO.

```ts
const userKey = cacheKeyBuilder('user');
userKey(42);
buildCacheKey('search', [{ page: 1, filter }]);
```

### Decorators

They work on any provider, the same way `@Atomic()` does: a property injection of `CacheService` is added to the class prototype.

```ts
@Injectable()
export class UserRepository {
  @Cacheable({ namespace: 'user', ttlSeconds: 60 })
  async findById(id: number): Promise<User | null> {}

  @Cacheable({ namespace: 'user-list', key: (page: number, filter: Filter) => [page, filter] })
  async list(page: number, filter: Filter): Promise<User[]> {}

  @CachePut({ namespace: 'user', key: (id: number) => id })
  async rename(id: number, name: string): Promise<User> {}

  @CacheEvict({ namespace: 'user', key: (id: number) => id })
  async remove(id: number): Promise<void> {}

  @CacheEvict({ namespace: 'user', allEntries: true })
  async purge(): Promise<void> {}
}
```

| Decorator | Options |
| --- | --- |
| `@Cacheable` | `namespace` (default `Class.method`), `key(...args)`, `ttlSeconds` (number, `null`, or a function resolved once), `condition(...args)`, `unless(result)`, `cacheNull` |
| `@CachePut` | Same as `@Cacheable`. Always runs the method, then stores the result |
| `@CacheEvict` | `namespace`, `key(...args)`, `resultKey(result)`, `pattern` (string or function), `allEntries`, `beforeInvocation`, `condition` |

Without a `key`, the arguments form the key. A matching `namespace` and `key` on a read and a write method is how they find the same entry. Eviction runs after the call unless `beforeInvocation` is set, so a failed write keeps the cached value.

`@TtlCache({ ttlSeconds, maxSize, perInstance, copyResults })` mirrors ArchiPy's `ttl_cache`: an in-process LRU with TTL, no Redis. Exceptions are not cached, `undefined` is, arguments that cannot be keyed bypass the cache, and async methods cache the awaited value. `clearTtlCache(instance, 'method')` empties it.

## Distributed lock

```ts
const handle = await lock.acquire('invoice:42', { ttlMs: 30_000, waitMs: 2_000 });
try {
  await work();
} finally {
  await handle.release();
}

await lock.withLock('invoice:42', async () => work(), { waitMs: 2_000 });

@WithLock({ key: (id: number) => `invoice:${id}`, waitMs: 2_000 })
async settle(id: number): Promise<void> {}
```

A lock is `SET key token NX PX ttl`. Release and extend compare the token on the server, so a lease that expired cannot release its successor's lock. `tryAcquire` returns `null` instead of throwing. `waitMs` retries with jitter. A failed release inside `withLock` is logged, not thrown, since the lease expires on its own. Pick a TTL longer than the work, or call `handle.extend()`. This is a single-instance lock, not Redlock.

## Rate limiting

Fixed windows on `INCREX` semantics, the primitive ArchiPy's rate limiter uses: the counter is bounded by the limit and its expiry is set once, when the window starts.

```ts
const result = await limiter.consume(`user:${id}`, [perSecond(5), perMinute(100)], { scope: 'search' });
if (!result.allowed) throw new RateLimitExceededError({ retryAfterSeconds: result.retryAfterSeconds });
```

`rateLimitWindow({ calls, seconds, minutes, ... })`, `perSecond`, `perMinute`, `perHour` and `perDay` build windows. Stacked windows are all checked and the tightest is reported. `cost` charges more than one unit. `failClosed` (default off) decides whether a Redis outage blocks or allows.

For HTTP, bind the interceptor and declare limits.

```ts
providers: [{ provide: APP_INTERCEPTOR, useExisting: RateLimitInterceptor }]

@Controller('search')
@RateLimit(perMinute(60))
export class SearchController {
  @Get()
  @RateLimit([perSecond(2), perMinute(30)], { scope: 'search' })
  search() {}

  @Get('health')
  @SkipRateLimit()
  health() {}
}
```

The caller is `user:<id>` from `request.user.id|sub|userId`, otherwise `ip:<address>`. `x-forwarded-for` is honoured only when the socket address is listed in `trustedProxies`. Pass `identify` to `@RateLimit` to override. Responses carry `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` and, on rejection, `Retry-After`; set `headers: false` to omit them. A rejection throws `RateLimitExceededError`, which `DomainExceptionFilter` renders as 429. Interceptor options: `defaultWindows`, `skipPaths`, `trustedProxies`, `headers`.

## Differences from ArchiPy

| ArchiPy | ArchiNest |
| --- | --- |
| `MASTER_HOST`, `SLAVE_HOST` | `HOST`, `REPLICA_HOST` |
| Unset values are `None` | Empty string or `0` |
| `MAX_CONNECTIONS` | None. ioredis multiplexes one connection per client, a cluster opens one per node, each subscription opens its own |
| `HEALTH_CHECK_INTERVAL`, `SOCKET_KEEPALIVE`, `RETRY_ON_TIMEOUT`, `CLUSTER_REQUIRE_FULL_COVERAGE` | Not available in ioredis |
| `decode_responses` | Always strings |
| `RedisMock` over fakeredis | `RedisMock` written for this package, no extra dependency |
| `increx` needs Redis 8.8 | A Lua script with the same arguments, works on any Redis with scripting |
| Sync and async adapter pairs | One async adapter |
| RediSearch handles, vector search, array commands | Not ported |

## Tests

```
npm test
```

Integration tests run against real servers and are skipped unless pointed at them.

```
docker run -d --rm -p 63790:6379 redis:7.4-alpine
ARCHINEST_TEST_REDIS_URL=redis://127.0.0.1:63790/0 npm run test:integration -w @archinest/redis
```

Optional: `ARCHINEST_TEST_REDIS_CLUSTER_NODES` (`host:port`), `ARCHINEST_TEST_REDIS_SENTINEL` (`host:port`, service `mymaster`), `ARCHINEST_TEST_REDIS_TLS_PORT` with `ARCHINEST_TEST_REDIS_TLS_DIR` (`ca.crt`, `client.crt`, `client.key`, server certificate for `localhost`). The integration run uses database 1 for the module tests and flushes it, so point it only at a throwaway server.
