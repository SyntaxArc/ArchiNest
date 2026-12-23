---
title: Redis
description: Store data, publish messages, consume streams, search and take locks with the ArchiNest Redis adapter.
---

# Redis

`@archinest/redis` puts an adapter over `ioredis`. `RedisPort` groups the commands by data type, `RedisMock`
implements the same port in memory, and driver errors become `CacheError` subclasses. The package also has a
[cache-aside service](../cache.md), a distributed lock and a rate limiter.

## Installation

```bash
npm install @archinest/redis @archinest/core @nestjs/common @nestjs/core reflect-metadata rxjs
```

## Configuration

The `REDIS` section of `BaseConfig` reads `REDIS__*` variables. All times are in seconds.

```bash
REDIS__HOST=cache.example.com
REDIS__PORT=6379
REDIS__USERNAME=app
REDIS__PASSWORD=change-me
REDIS__SSL=true
```

| Field | Default | Meaning |
| --- | --- | --- |
| `MODE` | `STANDALONE` | `STANDALONE`, `SENTINEL` or `CLUSTER` |
| `HOST`, `PORT`, `DATABASE` | `localhost`, `6379`, `0` | Server address |
| `REPLICA_HOST` | empty | Standalone read replica. Reads go there |
| `PROTOCOL` | `3` | RESP version, `2` or `3` |
| `SOCKET_CONNECT_TIMEOUT`, `SOCKET_TIMEOUT` | `5`, `5` | Connect and per command timeout |
| `RETRY_ATTEMPTS` | `0` | `0` keeps the `ioredis` retry behaviour |
| `LAZY_CONNECT` | `false` | When `false`, startup fails if the server is unreachable |

The other fields are listed in [`RedisConfigSection`](../../api_reference/configs.md#core.RedisConfigSection).

## Module wiring

`RedisModule` is global unless you pass `isGlobal: false`. It connects on startup and closes on shutdown.

```ts title="src/redis-setup.ts"
import { BaseConfig, buildConfig } from '@archinest/core';
import { RedisModule } from '@archinest/redis';

class AppConfig extends BaseConfig {}

const config = buildConfig(AppConfig);

export const redisModule = RedisModule.forRoot({
  config: config.REDIS,
  cache: { keyPrefix: 'orders:' },
  lock: { keyPrefix: 'orders:lock:' },
});
```

Use `forRootAsync({ inject, useFactory })` when the configuration is a provider. The module provides `RedisAdapter`,
`RedisPort`, a port for each of `KeysPort`, `StringsPort`, `HashesPort`, `ListsPort`, `SetsPort`, `SortedSetsPort`,
`PubsubPort` and `ClusterPort`, and the services `CacheService`, `DistributedLock`, `RateLimiter` and
`RateLimitInterceptor`. Streams and arrays have no token of their own: use `redis.streams` and `redis.arrays`.

## Keys and data types

Depend on the port, not on the adapter. Method names are the Redis command names.

```ts title="src/profile-demo.ts"
import 'reflect-metadata';
import { Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { RedisModule, RedisPort } from '@archinest/redis';

@Injectable()
class ProfileRedisAdapter {
  constructor(private readonly redis: RedisPort) {}

  async remember(id: string, name: string): Promise<void> {
    await this.redis.hashes.hset(`user:${id}`, { name, visits: 0 });
    await this.redis.keys.expire(`user:${id}`, 3600);
  }

  visit(id: string): Promise<number> {
    return this.redis.hashes.hincrBy(`user:${id}`, 'visits', 1);
  }

  async score(id: string, points: number): Promise<string[]> {
    await this.redis.sortedSets.zincrby('leaderboard', points, id);
    return this.redis.sortedSets.zrevrange('leaderboard', 0, 2);
  }
}

const moduleRef = await Test.createTestingModule({
  imports: [RedisModule.forTesting()],
  providers: [ProfileRedisAdapter],
}).compile();
const profiles = moduleRef.get(ProfileRedisAdapter);

await profiles.remember('ada', 'Ada');
console.log(await profiles.visit('ada'));
await profiles.score('ada', 10);
console.log(await profiles.score('grace', 30));
await moduleRef.close();
```

```text title="Output"
1
[ 'grace', 'ada' ]
```

| Property | Data |
| --- | --- |
| `keys` | Existence, TTL, `scanIter`, delete |
| `strings` | `get`, `set` with `ex`, `px`, `nx`, `xx`, counters |
| `hashes`, `lists`, `sets`, `sortedSets` | The matching Redis types |
| `streams` | Streams and consumer groups |
| `pubsub` | Publish and subscribe, including shard channels |
| `arrays` | Array commands |
| `cluster` | Slot and node information, `null` outside cluster mode |

`getPipeline()` returns a transaction (`MULTI`). `getPipeline(false)` returns a plain pipeline. Queue the commands
and call `exec()`.

```ts
import { RedisMock } from '@archinest/redis';

const redis = new RedisMock();
await redis.getPipeline().set('a', '1').incrBy('a', 4).exec();
console.log(await redis.strings.get('a'));
```

```text title="Output"
5
```

## Pub/Sub

A subscription uses its own connection and returns an object with `unsubscribe()`. `subscribe` takes channel names,
`psubscribe` takes patterns, and `ssubscribe` with `spublish` uses shard channels.

```ts
import { RedisMock } from '@archinest/redis';

const bus = new RedisMock();
const subscription = await bus.pubsub.psubscribe('orders:*', (message, channel) => {
  console.log(channel, message);
});

await bus.pubsub.publish('orders:created', 'order-42');
await subscription.unsubscribe();
console.log(await bus.pubsub.publish('orders:created', 'order-43'));
```

```text title="Output"
orders:created order-42
0
```

!!! warning
    Pub/Sub does not store messages. A subscriber that is offline misses them. Use a stream when you need delivery.

## Streams

A consumer group gives each entry to one consumer, and the entry stays pending until `xack`. `>` asks for entries
that no consumer of the group has received.

```ts
import { RedisMock } from '@archinest/redis';

const queue = new RedisMock();
await queue.streams.xgroupCreate('orders', 'billing', '0', { mkStream: true });
await queue.streams.xadd('orders', { id: '42' }, { maxLen: 10_000, approximate: true });

const batches = await queue.streams.xreadgroup('billing', 'worker-1', { orders: '>' }, { count: 10 });
for (const entry of batches.flatMap((batch) => batch.entries)) {
  console.log(entry.fields?.['id']);
  await queue.streams.xack('orders', 'billing', entry.id);
}
console.log((await queue.streams.xpending('orders', 'billing')).count);
```

```text title="Output"
42
0
```

Pass `block` (milliseconds) to wait for new entries. A blocking read runs on a separate connection. Use
`xautoclaim` to take over entries that a stopped consumer left pending.

## Search

`searchIndex(name)` returns a handle for RediSearch: index management, hash and JSON documents, `search`,
`hybridSearch` (`FT.HYBRID`), `aggregate` and aliases. The server needs the search module, and JSON documents need
RedisJSON. `RedisMock` does not support search and throws `CacheError`.

```ts
import { IndexSchemaDto, SearchQueryDto } from '@archinest/core';
import { RedisPort } from '@archinest/redis';

export async function findProducts(redis: RedisPort): Promise<string[]> {
  const index = redis.searchIndex('products');
  const schema = IndexSchemaDto.validate({
    fields: [
      { fieldType: 'text', name: 'title' },
      { fieldType: 'vector', name: 'embedding', dim: 3 },
    ],
  });
  await index.createIndex(schema, 'product:');
  await index.upsertHash('product:1', { title: 'blue shoes' }, 'embedding', [0.1, 0.2, 0.3]);
  const result = await index.search(SearchQueryDto.fromKnn([0.1, 0.2, 0.3], { k: 5 }));
  return result.hits.map((hit) => hit.docId);
}
```

The document id is the full key, so it has to start with the index prefix. `SearchQueryDto` also has `fromText`,
which escapes the search terms, `fromRange` and `fromHybrid`.

## Client-side caching

With `clientCache`, the adapter keeps replies of read commands in memory and drops them when the server reports a
write to the key. It works in standalone and cluster mode with `PROTOCOL` 3. Sentinel mode or protocol 2 throws
`ConfigurationError` at startup.

```ts
import { RedisConfigSection } from '@archinest/core';
import { RedisModule } from '@archinest/redis';

RedisModule.forRoot({ config: new RedisConfigSection(), clientCache: { maxSize: 5_000 } });
```

`maxSize` defaults to 10000 replies. `cachePredicate(command, keys)` limits which reads are cached.

## Distributed lock

A lock is `SET key token NX PX ttl`. Release and extend check the token on the server, so an expired lease cannot
release the lock of its successor. The default lease is 30 seconds. This is a lock on one Redis deployment, not
Redlock.

```ts
import { DistributedLock, RedisMock } from '@archinest/redis';

const lock = new DistributedLock(new RedisMock());

const handle = await lock.acquire('invoice:42', { ttlMs: 30_000 });
console.log(await lock.tryAcquire('invoice:42'));
await handle.release();

await lock.withLock('invoice:42', () => console.log('settling'), { waitMs: 2_000 });
```

```text title="Output"
null
settling
```

`acquire` and `withLock` throw `ResourceLockedError` when the lock stays taken for `waitMs` (default 0).
`tryAcquire` returns `null`. Pick a lease longer than the work, or call `handle.extend()`. On a method, use
`@WithLock`, which needs `RedisModule` to be imported.

```ts
import { Injectable } from '@nestjs/common';
import { WithLock } from '@archinest/redis';

@Injectable()
export class InvoiceLogic {
  @WithLock<[number]>({ key: (id) => `invoice:${id}`, waitMs: 2_000 })
  async settle(id: number): Promise<number> {
    return id;
  }
}
```

The [scheduler tutorial](../scheduler.md) uses a lock to run a job on one replica.

## Rate limiting

`RateLimiter` counts calls in fixed windows. All windows you pass are checked.

```ts
import { RateLimiter, RedisMock, perMinute } from '@archinest/redis';

const limiter = new RateLimiter(new RedisMock());
for (let call = 0; call < 3; call += 1) {
  const result = await limiter.consume('user:7', perMinute(2));
  console.log(result.allowed, result.remaining);
}
```

```text title="Output"
true 1
true 0
false 0
```

For HTTP, bind `RateLimitInterceptor` as an `APP_INTERCEPTOR` with `useExisting` and put
`@RateLimit(perMinute(60))` on a controller or route. A rejected request gets status 429. When Redis is down, calls
are allowed unless `rateLimit.failClosed` is set.

## Cluster and Sentinel

=== "Cluster"

    ```bash
    REDIS__MODE=CLUSTER
    REDIS__CLUSTER_NODES='["redis-1.example.com:6379","redis-2.example.com:6379"]'
    ```

=== "Sentinel"

    ```bash
    REDIS__MODE=SENTINEL
    REDIS__SENTINEL_NODES='["sentinel-1.example.com:26379"]'
    REDIS__SENTINEL_SERVICE_NAME=mymaster
    ```

In cluster mode, `DATABASE` is ignored. `keys.delete`, `keys.unlink`, `keys.exists`, `strings.mget` and
`strings.mset` group their keys by slot, `keys.scanIter` visits every master and `keys.scan` is rejected. A
transaction cannot span slots, so give related keys a common hash tag such as `{user:7}:cart`. `keySlot(key)`
returns the slot of a key. Reads use replicas unless `CLUSTER_READ_FROM_REPLICAS` is `false`.

## Error handling

The error classes are in `@archinest/core`. The driver error is kept as `cause`.

| Class | Status | Raised for |
| --- | --- | --- |
| `CacheUnavailableError` | 503 | Refused or lost connection, `LOADING`, `READONLY`, `CLUSTERDOWN` |
| `CacheTimeoutError` | 504 | Command or connect timeout |
| `CacheAuthenticationError` | 500 | `NOAUTH`, `WRONGPASS`, `NOPERM` |
| `CacheWrongTypeError` | 500 | `WRONGTYPE` |
| `CacheError` | 500 | Any other failure, base class of the above |

```ts
import { CacheWrongTypeError } from '@archinest/core';
import { RedisMock } from '@archinest/redis';

const store = new RedisMock();
await store.strings.set('greeting', 'hello');
try {
  await store.lists.lpush('greeting', 'again');
} catch (error) {
  if (!(error instanceof CacheWrongTypeError)) throw error;
  console.log(error.code);
}
```

```text title="Output"
CACHE_WRONG_TYPE
```

For health probes, `check()` returns `{ redis: { status, mode, latencyMs } }` and never throws. See
[health checks](../health_checks.md).

## Testing

`RedisModule.forTesting()` provides a `RedisMock` as `RedisPort`, with the resource ports and services on top of it.
The mock keeps data in memory, throws the same typed errors and has its own clock, so a test can expire keys without
waiting.

```ts
import { RedisMock } from '@archinest/redis';

const mock = new RedisMock();
await mock.strings.set('otp', '1234', { ex: 60 });
mock.advanceTime(60_000);
console.log(await mock.strings.get('otp'));
```

```text title="Output"
null
```

The mock has no search and no node backup commands.

## See also

- [Caching](../cache.md)
- [Scheduler](../scheduler.md)
- [Testing strategy](../testing_strategy.md)
- [Redis API reference](../../api_reference/adapters/redis.md#redis.RedisAdapter)
