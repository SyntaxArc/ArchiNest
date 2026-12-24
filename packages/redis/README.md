<!-- Generated from docs/tutorials/adapters/redis.md by "npm run docs:readmes". Edit that page instead. -->

# @archinest/redis

`@archinest/redis` puts an adapter over `ioredis`. `RedisPort` groups the commands by data type, `RedisMock`
implements the same port in memory, and driver errors become `CacheError` subclasses. The package also has a
[cache-aside service](https://syntaxarc.github.io/ArchiNest/tutorials/cache/), a distributed lock and a rate limiter.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/redis/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/redis/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

## Installation

```bash
npm install @archinest/redis @archinest/core @nestjs/common @nestjs/core reflect-metadata rxjs
```

## Configuration

The `REDIS` section of `BaseConfig` reads `REDIS__*` variables. All times are in seconds.

```bash
REDIS__MASTER_HOST=cache.example.com
REDIS__PORT=6379
REDIS__USERNAME=app
REDIS__PASSWORD=change-me
REDIS__TLS__IS_ENABLED=true
```

| Field | Default | Meaning |
| --- | --- | --- |
| `MODE` | `STANDALONE` | `STANDALONE`, `SENTINEL` or `CLUSTER` |
| `MASTER_HOST`, `PORT`, `DATABASE` | `localhost`, `6379`, `0` | Server address |
| `SLAVE_HOST` | empty | Standalone read replica. Reads go there |
| `UNIX_SOCKET_PATH` | empty | Connect through a socket instead of a port |
| `USERNAME`, `PASSWORD` | empty | ACL user and password |
| `PROTOCOL` | `3` | RESP version, `2` or `3` |
| `CLIENT_NAME` | empty | Shown in `CLIENT LIST` |
| `SOCKET_CONNECT_TIMEOUT`, `SOCKET_TIMEOUT` | `5`, `5` | Connect and per command timeout |
| `HEALTH_CHECK_INTERVAL` | `10` | Pings an idle connection. `0` is off |
| `LAZY_CONNECT` | `false` | When `false`, startup fails if the server is unreachable |
| `TLS__IS_ENABLED`, `TLS__CHECK_HOSTNAME` | `false`, `true` | TLS |
| `TLS__CA_CERTS`, `TLS__CERTFILE`, `TLS__KEYFILE` | empty | PEM file paths. Set certificate and key together |
| `RETRY__ATTEMPTS` | unset | Unset keeps the retry behaviour of `ioredis` |
| `RETRY__BACKOFF_BASE`, `RETRY__BACKOFF_CAP` | `0.008`, `0.512` | Delay between retries |
| `RETRY__ON_TIMEOUT` | `false` | Also retry a command that timed out. It may then run twice |

The other fields are listed in [`RedisConfigSection`](https://syntaxarc.github.io/ArchiNest/api_reference/configs/#core.RedisConfigSection).

## Module wiring

`src/app.module.ts`

```ts
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { BaseConfig, ConfigModule } from '@archinest/core';
import { RedisModule } from '@archinest/redis';

export class AppConfig extends BaseConfig {}

@Module({ imports: [ConfigModule.forRoot(AppConfig), RedisModule] })
export class AppModule {}
```

The module reads `REDIS` from the global configuration, is global, connects on startup and closes on shutdown. Key
prefixes and the like go in `forRoot`:

```ts
import { RedisModule } from '@archinest/redis';

export const redisModule = RedisModule.forRoot({
  cache: { keyPrefix: 'orders:', defaultTtlSeconds: 300 },
  lock: { keyPrefix: 'orders:lock:' },
  rateLimit: { trustedProxies: ['10.0.0.1'] },
});
```

For a second server, pass another section as `config`. The module provides `RedisAdapter`, `RedisPort`, a port for each of `KeysPort`, `StringsPort`, `HashesPort`, `ListsPort`, `SetsPort`, `SortedSetsPort`,
`PubsubPort` and `ClusterPort`, and the services `CacheService`, `DistributedLock`, `RateLimiter` and
`RateLimitInterceptor`. Streams and arrays have no token of their own: use `redis.streams` and `redis.arrays`.

## Keys and data types

Depend on the port, not on the adapter. Method names are the Redis command names.

`src/profile-demo.ts`

```ts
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

Output:

```text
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

Values are strings, numbers or `Buffer`s. Replies are strings; `strings.getBuffer` and `hashes.hgetBuffer` return the
bytes. Newer commands are there too, such as set members with an expiry (`sets.saddex`, `sets.sexpire`),
`sortedSets.zmove` and `lists.lmovem`. The server has to know them.

### Pipelines and transactions

`getPipeline()` returns a transaction (`MULTI`), and `getPipeline(false)` a plain pipeline. Common commands can be
chained, and every other one is under the property of its data type. `exec()` returns the replies in order.

```ts
import { RedisMock } from '@archinest/redis';

const redis = new RedisMock();
const pipeline = redis.getPipeline().set('a', '1').incrBy('a', 4);
void pipeline.sortedSets.zincrby('scores', 2, 'ada');
await pipeline.exec();
console.log(await redis.strings.get('a'), await redis.sortedSets.zscore('scores', 'ada'));
```

Output:

```text
5 2
```

`watch` runs a transaction that depends on what it read. When another client changes a watched key first, `exec()`
throws `RedisWatchError` and nothing is written, so you can read again and retry.

```ts
import { RedisMock } from '@archinest/redis';

const stock = new RedisMock();
await stock.strings.set('stock:42', '3');

const reserved = await stock.watch('stock:42', async (watched) => {
  const left = Number(await watched.strings.get('stock:42'));
  if (left === 0) return false;
  await watched.multi().set('stock:42', left - 1).exec();
  return true;
});
console.log(reserved, await stock.strings.get('stock:42'));
```

Output:

```text
true 2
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

Output:

```text
orders:created order-42
0
```

> **Warning**
>
> Pub/Sub does not store messages. A subscriber that is offline misses them. Use a stream when you need delivery.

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

Output:

```text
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
which escapes the search terms, `fromRange` and `fromHybrid`. `search` reports the query time as `durationMs`.
`rawSearch` and `rawAggregate` return the reply of the server, and the `extraArguments` option adds arguments that the
DTOs do not have. The options of `hybridSearch` group the hits, apply expressions, or read a large result through a
cursor.

## Client-side caching

With `clientCache`, the adapter keeps replies of read commands in memory and drops them when the server reports a
write to the key. It works in standalone and cluster mode with `PROTOCOL` 3. Sentinel mode or protocol 2 throws
`ConfigurationError` at startup.

```ts
import { RedisModule } from '@archinest/redis';

export const redisModule = RedisModule.forRoot({ clientCache: { maxSize: 5_000 } });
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

Output:

```text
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

The [scheduler tutorial](https://syntaxarc.github.io/ArchiNest/tutorials/scheduler/) uses a lock to run a job on one replica.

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

Output:

```text
true 1
true 0
false 0
```

For HTTP, bind `RateLimitInterceptor` as an `APP_INTERCEPTOR` with `useExisting` and put
`@RateLimit(perMinute(60))` on a controller or route; `@SkipRateLimit()` exempts a route. The caller is the user of the
request, or else the IP address. `x-forwarded-for` counts only when the request comes from one of
`rateLimit.trustedProxies`. A rejected request gets status 429 with `Retry-After`. When Redis is down, calls are allowed
unless `rateLimit.failClosed` is set.

## Cluster and Sentinel

A cluster needs its nodes:

```bash
REDIS__MODE=CLUSTER
REDIS__CLUSTER__NODES=redis-1.example.com:6379,redis-2.example.com:6379
```

Sentinel needs the sentinels and the name of the service:

```bash
REDIS__MODE=SENTINEL
REDIS__SENTINEL__NODES=sentinel-1.example.com:26379
REDIS__SENTINEL__SERVICE_NAME=mymaster
```

In cluster mode, `DATABASE` is ignored. `keys.delete`, `keys.unlink`, `keys.exists`, `strings.mget` and
`strings.mset` group their keys by slot, `keys.scanIter` visits every master and `keys.scan` is rejected. A
transaction cannot span slots, so give related keys a common hash tag such as `{user:7}:cart`. `keySlot(key)`
returns the slot of a key. Reads use replicas unless `CLUSTER__READ_FROM_REPLICAS` is `false`. A command of a server
module is sent to a master, unless `forRoot({ commandRouting: { 'MY.GET': { readOnly: true } } })` marks it as a read.
`SENTINEL__USERNAME`, `SENTINEL__PASSWORD` and `SENTINEL__SOCKET_TIMEOUT` apply to the sentinels.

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

Output:

```text
CACHE_WRONG_TYPE
```

For health probes, `check()` returns `{ redis: { status, mode, latencyMs } }` and never throws. See
[health checks](https://syntaxarc.github.io/ArchiNest/tutorials/health_checks/).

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

Output:

```text
null
```

The mock has no search and no node backup commands.

## See also

- [Caching](https://syntaxarc.github.io/ArchiNest/tutorials/cache/)
- [Scheduler](https://syntaxarc.github.io/ArchiNest/tutorials/scheduler/)
- [Testing strategy](https://syntaxarc.github.io/ArchiNest/tutorials/testing_strategy/)
- [Redis API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/redis/#redis.RedisAdapter)

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
