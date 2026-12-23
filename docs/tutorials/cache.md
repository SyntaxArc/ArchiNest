---
title: Caching
description: Cache results in process with @TtlCache, or share them through Redis with the cache-aside service and decorators.
---

# Caching

ArchiNest has two kinds of cache. `@TtlCache` keeps results in the memory of one process and needs no server.
The cache service of `@archinest/redis` stores them in Redis, so every replica sees the same entries.

## Installation

`@TtlCache` is part of `@archinest/core`. The Redis cache needs `@archinest/redis`.

```bash
npm install @archinest/core @archinest/redis @nestjs/common @nestjs/core reflect-metadata rxjs
```

## In-process cache

The decorator works on methods. A second call with the same arguments returns the stored result.

```ts title="src/rates-demo.ts"
import 'reflect-metadata';
import { TtlCache, clearTtlCache } from '@archinest/core';

class Rates {
  @TtlCache({ ttlSeconds: 60, maxSize: 100 })
  rateOf(currency: string): number {
    console.log(`fetching ${currency}`);
    return 1;
  }
}

const rates = new Rates();
rates.rateOf('EUR');
rates.rateOf('EUR');
clearTtlCache(rates, 'rateOf');
rates.rateOf('EUR');
```

```text title="Output"
fetching EUR
fetching EUR
```

| Option | Default | Meaning |
| --- | --- | --- |
| `ttlSeconds` | `300` | Lifetime of an entry. A function is called once, when the class is defined |
| `maxSize` | `100` | Entry limit. The least recently used entry is dropped |
| `perInstance` | `false` | Give each instance its own entries |
| `copyResults` | `false` | Return a `structuredClone` of the result |

It behaves as follows:

- Errors are not cached. `undefined` and `null` results are cached.
- An `async` method caches the resolved value. Concurrent misses can run the method more than once.
- Instances share entries unless `perInstance` is set. Use `perInstance` when the result depends on instance state.
- A call with a function or symbol argument, or with arguments that cannot be serialised, runs the method without
  caching.
- Entries are lost on restart and are not shared between replicas.

## Redis cache-aside

`RedisModule` provides `CacheService`. `getOrSet` returns the stored value, or runs the loader and stores its result
as JSON.

```ts title="src/product-demo.ts"
import 'reflect-metadata';
import { Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CacheService, RedisModule } from '@archinest/redis';

@Injectable()
class ProductLogic {
  constructor(private readonly cache: CacheService) {}

  price(sku: string): Promise<number> {
    const load = async (): Promise<number> => {
      console.log(`loading ${sku}`);
      return 100;
    };
    return this.cache.getOrSet(this.cache.key('price', sku), load, { ttlSeconds: 60 });
  }

  forget(sku: string): Promise<number> {
    return this.cache.delete(this.cache.key('price', sku));
  }
}

const moduleRef = await Test.createTestingModule({
  imports: [RedisModule.forTesting()],
  providers: [ProductLogic],
}).compile();
const products = moduleRef.get(ProductLogic);

console.log(await products.price('A1'));
console.log(await products.price('A1'));
await products.forget('A1');
console.log(await products.price('A1'));
await moduleRef.close();
```

```text title="Output"
loading A1
100
100
loading A1
100
```

A miss from `get` is `undefined`, and a stored `null` is `null`. `getOrSet` shares one load between concurrent
callers in the same process. It does not cache errors or `undefined`. It caches `null` unless `cacheNull` is
`false`, and `shouldCache` can reject other values.

### Options

Set them in `cache` of `RedisModule.forRoot`.

| Option | Default | Meaning |
| --- | --- | --- |
| `keyPrefix` | empty | Put before every key |
| `defaultTtlSeconds` | `300` | `null` stores without expiry |
| `ttlJitterRatio` | `0` | Adds up to this share of the TTL, so entries do not expire together |
| `failOpen` | `true` | A Redis failure on read or write logs a warning and uses the loader |
| `serializer` | JSON | Object with `serialize` and `deserialize` |
| `keys` | `:`, `128` | `separator` and `maxPartLength` of generated keys |

!!! note
    JSON turns a `Date` into a string and drops class prototypes. Cache plain data, or set a `serializer`.

`buildCacheKey` and `cacheKeyBuilder` build the same keys outside the service. Objects are hashed independently of
property order, and long strings are hashed.

## Decorators

`@Cacheable`, `@CachePut` and `@CacheEvict` apply the same service to a method of any provider. `RedisModule` has to
be imported. Read and write methods find the same entry when they share `namespace` and key.

```ts title="src/user-demo.ts"
import 'reflect-metadata';
import { Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CacheEvict, CachePut, Cacheable, RedisModule } from '@archinest/redis';

@Injectable()
class UserRepository {
  private name = 'Ada';

  @Cacheable({ namespace: 'user', ttlSeconds: 60 })
  async findName(id: number): Promise<string> {
    console.log(`query ${id}`);
    return this.name;
  }

  @CachePut<[number, string]>({ namespace: 'user', key: (id) => id })
  async rename(id: number, name: string): Promise<string> {
    this.name = name;
    return name;
  }

  @CacheEvict({ namespace: 'user' })
  async remove(id: number): Promise<void> {
    this.name = `deleted ${id}`;
  }
}

const moduleRef = await Test.createTestingModule({
  imports: [RedisModule.forTesting()],
  providers: [UserRepository],
}).compile();
const users = moduleRef.get(UserRepository);

console.log(await users.findName(1));
await users.rename(1, 'Grace');
console.log(await users.findName(1));
await users.remove(1);
console.log(await users.findName(1));
await moduleRef.close();
```

```text title="Output"
query 1
Ada
Grace
query 1
deleted 1
```

| Decorator | Options |
| --- | --- |
| `@Cacheable` | `namespace` (default `Class.method`), `key`, `ttlSeconds`, `condition`, `unless`, `cacheNull` |
| `@CachePut` | The same. It always runs the method and stores the result |
| `@CacheEvict` | `namespace`, `key`, `resultKey`, `pattern`, `allEntries`, `beforeInvocation`, `condition` |

Without `key`, all arguments form the key. A write method usually has more arguments than the read method, so give it
a `key`.

## Invalidation

Remove an entry when its source changes.

- `@CacheEvict` with `key` or `resultKey` removes one entry. `resultKey` builds the key from the return value.
- `allEntries: true` removes the keys that start with `namespace:`. A method without arguments is stored under the
  bare namespace, so evict it with its own `@CacheEvict` without `allEntries`.
- `pattern`, or `cache.deleteByPattern(pattern)`, scans and unlinks matching keys in batches of 500.
- Eviction runs after the method succeeds. `beforeInvocation: true` runs it first.

!!! warning "Evict after the commit"
    Inside a transaction, another request can read the old row and cache it again before the commit. Put
    `@CacheEvict` above `@Atomic()` on the logic method, so that eviction runs after the transaction has ended.

## Error handling

With `failOpen`, reads and writes survive a Redis outage and every call goes to the loader, so size the database for
that. `delete` and `deleteByPattern` always throw a `CacheError`, because a silent failure would leave stale data.
With `failOpen: false`, reads and writes throw as well. The classes are listed in the
[Redis tutorial](adapters/redis.md#error-handling).

## Testing

`RedisModule.forTesting()` gives the service and decorators a `RedisMock`. Pass your own mock to control its clock and
test expiry.

```ts
import { CacheService, RedisMock } from '@archinest/redis';

const mock = new RedisMock();
const cache = new CacheService(mock, { keyPrefix: 'test:' });
await cache.set('k', { id: 1 }, 10);
mock.advanceTime(10_000);
console.log(await cache.get('k'));
```

```text title="Output"
undefined
```

## See also

- [Redis](adapters/redis.md)
- [Decorators](helpers/decorators.md)
- [Redis API reference](../api_reference/adapters/redis.md#redis.CacheService)
