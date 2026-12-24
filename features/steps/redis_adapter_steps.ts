import 'reflect-metadata';
import assert from 'node:assert/strict';
import { DomainExceptionFilter, RedisConfigSection, RedisMode } from '@archinest/core';
import {
  CacheService,
  ClusterPort,
  DistributedLock,
  KeysPort,
  RateLimiter,
  RedisAdapter,
  RedisMock,
  RedisModule,
  RedisPort,
  StringsPort,
  keySlot,
  perMinute,
} from '@archinest/redis';
import type { IncrExOptions, IncrExResult, RedisHealthResult, RedisModuleOptions, ZAddOptions } from '@archinest/redis';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import { Module } from '@nestjs/common';
import type { INestApplication, INestApplicationContext, Provider, Type } from '@nestjs/common';
import { APP_FILTER, HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { ScenarioContext } from '../scenario_context.js';
import { ContainerManager } from '../test_containers.js';
import { eventually, sleep } from '../test_helpers.js';

export type AdapterKind = 'mock' | 'container' | 'cluster';

export function containerConfig(database = 0): RedisConfigSection {
  const redis = ContainerManager.get('redis');
  const config = new RedisConfigSection();
  config.MASTER_HOST = redis.host;
  config.PORT = redis.port;
  config.DATABASE = database;
  return config;
}

export function clusterConfig(): RedisConfigSection {
  const config = new RedisConfigSection();
  config.MODE = RedisMode.Cluster;
  config.CLUSTER.NODES = ContainerManager.get('redis-cluster').nodes;
  config.CLUSTER.READ_FROM_REPLICAS = false;
  return config;
}

export function splitList(text: string): string[] {
  return text.split(',').map((item) => item.trim()).filter((item) => item !== '');
}

export function parseMapping(text: string): Record<string, string> {
  return Object.fromEntries(
    splitList(text).map((pair) => {
      const separator = pair.indexOf('=');
      return [pair.slice(0, separator), pair.slice(separator + 1)];
    }),
  );
}

export async function connectAdapter(
  world: ScenarioContext,
  kind: string,
  configure?: (config: RedisConfigSection) => void,
): Promise<RedisPort> {
  if (kind !== 'mock' && kind !== 'container' && kind !== 'cluster') throw new Error(`unknown adapter type "${kind}"`);
  const config = kind === 'container' ? containerConfig() : kind === 'cluster' ? clusterConfig() : new RedisConfigSection();
  configure?.(config);
  if (kind === 'mock') {
    const mock = new RedisMock({ config });
    world.store('redis', mock);
    world.store('mock', mock);
    return mock;
  }
  const adapter = new RedisAdapter(config);
  await adapter.connect();
  await adapter.flushDb();
  world.store('redis', adapter);
  world.store('adapter', adapter);
  world.onCleanup(async () => {
    await adapter.flushDb().catch(() => false);
    await adapter.close();
  });
  return adapter;
}

export function redisOf(world: ScenarioContext): RedisPort {
  return world.require<RedisPort>('redis');
}

export function mockOf(world: ScenarioContext): RedisMock {
  return world.require<RedisMock>('mock');
}

export function adapterOf(world: ScenarioContext): RedisAdapter {
  return world.require<RedisAdapter>('adapter');
}

export function setResult(world: ScenarioContext, value: unknown): void {
  world.store('result', value);
}

export function resultOf<T>(world: ScenarioContext): T {
  return world.require<T>('result');
}

export async function attempt(world: ScenarioContext, action: () => Promise<unknown>): Promise<void> {
  try {
    setResult(world, await action());
    world.store('error', undefined);
  } catch (error) {
    world.store('error', error);
  }
}

export function unreachableAdapter(world: ScenarioContext): RedisAdapter {
  const config = containerConfig();
  config.PORT = 1;
  config.SOCKET_TIMEOUT = 0.3;
  const adapter = new RedisAdapter(config);
  world.onCleanup(() => adapter.close());
  return adapter;
}

export interface BootOptions {
  redis?: Partial<Omit<RedisModuleOptions, 'config'>>;
  providers?: Provider[];
  controllers?: Type<unknown>[];
  http?: boolean;
  configure?: (app: INestApplication) => void;
}

export async function bootRedisApp(world: ScenarioContext, options: BootOptions = {}): Promise<INestApplication> {
  const filter: Provider = {
    provide: APP_FILTER,
    useFactory: (host: HttpAdapterHost) => new DomainExceptionFilter(host),
    inject: [HttpAdapterHost],
  };

  @Module({
    imports: [RedisModule.forRoot({ config: containerConfig(), ...options.redis })],
    providers: [...(options.providers ?? []), ...(options.http === true ? [filter] : [])],
    controllers: options.controllers ?? [],
  })
  class ScenarioModule {}

  const module = await Test.createTestingModule({ imports: [ScenarioModule] }).compile();
  const app = module.createNestApplication({ logger: false });
  options.configure?.(app);
  if (options.http === true) await app.listen(0, 'localhost');
  else await app.init();
  const redis = app.get(RedisPort);
  await redis.flushDb();
  world.store('app', app);
  world.store('redis', redis);
  world.store('adapter', app.get(RedisAdapter));
  world.onCleanup(async () => {
    await redis.flushDb().catch(() => false);
    await app.close();
  });
  return app;
}

Given('a configured {word}', async function (this: ScenarioContext, kind: string) {
  await connectAdapter(this, kind);
});

When('I store the key {string} with value {string} in {word}', async function (this: ScenarioContext, key: string, value: string, _kind: string) {
  setResult(this, await redisOf(this).strings.set(key, value));
});

When(
  'I store the key {string} with value {string} and expiry {int} seconds in {word}',
  async function (this: ScenarioContext, key: string, value: string, seconds: number, _kind: string) {
    setResult(this, await redisOf(this).strings.set(key, value, { ex: seconds }));
  },
);

When(
  'I store the key {string} with value {string} only if absent in {word}',
  async function (this: ScenarioContext, key: string, value: string, _kind: string) {
    setResult(this, await redisOf(this).strings.set(key, value, { nx: true }));
  },
);

When(
  'I store the key {string} with value {string} only if present in {word}',
  async function (this: ScenarioContext, key: string, value: string, _kind: string) {
    setResult(this, await redisOf(this).strings.set(key, value, { xx: true }));
  },
);

Then('the store operation should succeed', function (this: ScenarioContext) {
  assert.equal(resultOf<boolean>(this), true);
});

Then('the store operation should be refused', function (this: ScenarioContext) {
  assert.equal(resultOf<boolean>(this), false);
});

Then('the store with expiry should succeed', function (this: ScenarioContext) {
  assert.equal(resultOf<boolean>(this), true);
});

When('I retrieve the value for key {string} from {word}', async function (this: ScenarioContext, key: string, _kind: string) {
  setResult(this, await redisOf(this).strings.get(key));
});

Then('the retrieved value should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(resultOf<string | null>(this), expected);
});

When('I remove the key {string} from {word}', async function (this: ScenarioContext, key: string, _kind: string) {
  setResult(this, await redisOf(this).keys.delete(key));
});

Then('the remove operation should delete one key', function (this: ScenarioContext) {
  assert.equal(resultOf<number>(this), 1);
});

When('I check if {string} exists in {word}', async function (this: ScenarioContext, key: string, _kind: string) {
  setResult(this, (await redisOf(this).keys.exists(key)) === 1);
});

Then('the key should not exist', function (this: ScenarioContext) {
  assert.equal(resultOf<boolean>(this), false);
});

Then('the key should exist', function (this: ScenarioContext) {
  assert.equal(resultOf<boolean>(this), true);
});

When('I check the TTL for key {string} in {word}', async function (this: ScenarioContext, key: string, _kind: string) {
  setResult(this, await redisOf(this).keys.ttl(key));
});

Then('the TTL should be between {int} and {int}', function (this: ScenarioContext, low: number, high: number) {
  const ttl = resultOf<number>(this);
  assert.ok(ttl >= low && ttl <= high, `ttl ${ttl} is outside ${low}..${high}`);
});

Then('the TTL should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

When('I check the PTTL for key {string} in {word}', async function (this: ScenarioContext, key: string, _kind: string) {
  setResult(this, await redisOf(this).keys.pttl(key));
});

Then('the PTTL should be positive', function (this: ScenarioContext) {
  assert.ok(resultOf<number>(this) > 0);
});

When('I set the expiry of key {string} to {int} seconds in {word}', async function (this: ScenarioContext, key: string, seconds: number, _kind: string) {
  setResult(this, await redisOf(this).keys.expire(key, seconds));
});

When('I persist the key {string} in {word}', async function (this: ScenarioContext, key: string, _kind: string) {
  setResult(this, await redisOf(this).keys.persist(key));
});

Then('the expiry change should be applied', function (this: ScenarioContext) {
  assert.equal(resultOf<boolean>(this), true);
});

Then('the expiry change should not be applied', function (this: ScenarioContext) {
  assert.equal(resultOf<boolean>(this), false);
});

When('I getset key {string} to value {string} in {word}', async function (this: ScenarioContext, key: string, value: string, _kind: string) {
  setResult(this, await redisOf(this).strings.getSet(key, value));
});

Then('the getset old value should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(resultOf<string | null>(this), expected);
});

When('I getdel key {string} in {word}', async function (this: ScenarioContext, key: string, _kind: string) {
  setResult(this, await redisOf(this).strings.getDel(key));
});

Then('the getdel value should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(resultOf<string | null>(this), expected);
});

When('I append {string} to key {string} in {word}', async function (this: ScenarioContext, text: string, key: string, _kind: string) {
  setResult(this, await redisOf(this).strings.append(key, text));
});

Then('the append length should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

When('I create a {word} key {string} in {word}', async function (this: ScenarioContext, type: string, key: string, _kind: string) {
  const redis = redisOf(this);
  const creators: Record<string, () => Promise<unknown>> = {
    string: () => redis.strings.set(key, 'v'),
    list: () => redis.lists.rpush(key, 'a'),
    hash: () => redis.hashes.hset(key, 'f', 'v'),
    set: () => redis.sets.sadd(key, 'a'),
    zset: () => redis.sortedSets.zadd(key, { a: 1 }),
  };
  const create = creators[type];
  assert.ok(create, `unknown redis type ${type}`);
  await create();
});

When('I check the type of key {string} in {word}', async function (this: ScenarioContext, key: string, _kind: string) {
  setResult(this, await redisOf(this).keys.type(key));
});

Then('the key type should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(resultOf<string>(this), expected);
});

When('I increment key {string} by {int} in {word}', async function (this: ScenarioContext, key: string, amount: number, _kind: string) {
  setResult(this, await redisOf(this).strings.incrBy(key, amount));
});

When('I decrement key {string} by {int} in {word}', async function (this: ScenarioContext, key: string, amount: number, _kind: string) {
  setResult(this, await redisOf(this).strings.decrBy(key, amount));
});

When('I increment key {string} by the fraction {float} in {word}', async function (this: ScenarioContext, key: string, amount: number, _kind: string) {
  setResult(this, await redisOf(this).strings.incrByFloat(key, amount));
});

Then('the counter value should be {float}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

When(
  'I mset {string} to {string} and {string} to {string} in {word}',
  async function (this: ScenarioContext, first: string, firstValue: string, second: string, secondValue: string, _kind: string) {
    setResult(this, await redisOf(this).strings.mset({ [first]: firstValue, [second]: secondValue }));
  },
);

When('I mget keys {string} and {string} from {word}', async function (this: ScenarioContext, first: string, second: string, _kind: string) {
  setResult(this, await redisOf(this).strings.mget(first, second));
});

Then('the mget values should be {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(resultOf<(string | null)[]>(this), splitList(expected));
});

When('I count the existing keys {string} and {string} in {word}', async function (this: ScenarioContext, first: string, second: string, _kind: string) {
  setResult(this, await redisOf(this).keys.exists(first, second));
});

Then('the existing key count should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

When('I delete the keys {string} and {string} in {word}', async function (this: ScenarioContext, first: string, second: string, _kind: string) {
  setResult(this, await redisOf(this).keys.delete(first, second));
});

Then('the deleted key count should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

When('I ping the server in {word}', async function (this: ScenarioContext, _kind: string) {
  setResult(this, await redisOf(this).ping());
});

Then('the ping should succeed', function (this: ScenarioContext) {
  assert.equal(resultOf<boolean>(this), true);
});

When('I increment the non-numeric key {string} in {word}', async function (this: ScenarioContext, key: string, _kind: string) {
  const redis = redisOf(this);
  await redis.strings.set(key, 'not-a-number');
  await attempt(this, () => redis.strings.incrBy(key));
});

When('I read the string key {string} as a hash in {word}', async function (this: ScenarioContext, key: string, _kind: string) {
  const redis = redisOf(this);
  await attempt(this, () => redis.hashes.hget(key, 'field'));
});

async function collect(source: AsyncIterable<string>): Promise<string[]> {
  const items: string[] = [];
  for await (const item of source) items.push(item);
  return items;
}

When('I find keys matching {string} in {word}', async function (this: ScenarioContext, pattern: string, _kind: string) {
  setResult(this, await redisOf(this).keys.keys(pattern));
});

Then('the found keys should include {string} and {string}', function (this: ScenarioContext, first: string, second: string) {
  const found = resultOf<string[]>(this);
  assert.ok(found.includes(first) && found.includes(second), `found ${found.join(',')}`);
});

When('I scan keys matching {string} in {word}', async function (this: ScenarioContext, pattern: string, _kind: string) {
  this.store('scanned', await collect(redisOf(this).keys.scanIter({ match: pattern })));
});

Then('the scanned keys should include {string} and {string}', function (this: ScenarioContext, first: string, second: string) {
  const scanned = this.require<string[]>('scanned');
  assert.ok(scanned.includes(first) && scanned.includes(second), `scanned ${scanned.join(',')}`);
});

When('I store {int} numbered keys with the prefix {string} in {word}', async function (this: ScenarioContext, count: number, prefix: string, _kind: string) {
  const mapping = Object.fromEntries(Array.from({ length: count }, (_, index) => [`${prefix}:${String(index).padStart(2, '0')}`, '1']));
  await redisOf(this).strings.mset(mapping);
});

When(
  'I scan keys matching {string} page by page with a count of {int} in {word}',
  async function (this: ScenarioContext, pattern: string, count: number, _kind: string) {
    const redis = redisOf(this);
    const seen = new Set<string>();
    let cursor = '0';
    do {
      const page = await redis.keys.scan(cursor, { match: pattern, count });
      for (const item of page.items) seen.add(item);
      cursor = page.cursor;
    } while (cursor !== '0');
    this.store('scanned', [...seen]);
  },
);

When(
  'I iterate keys matching {string} with a count of {int} in {word}',
  async function (this: ScenarioContext, pattern: string, count: number, _kind: string) {
    this.store('scanned', await collect(redisOf(this).keys.scanIter({ match: pattern, count })));
  },
);

When('I iterate keys of type {string} in {word}', async function (this: ScenarioContext, type: string, _kind: string) {
  this.store('scanned', await collect(redisOf(this).keys.scanIter({ type })));
});

Then('the scanned keys should number {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(this.require<string[]>('scanned').length, expected);
});

Then('the scanned keys should be exactly {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(this.require<string[]>('scanned'), [expected]);
});

When('I delete every key matching {string} while iterating in {word}', async function (this: ScenarioContext, pattern: string, _kind: string) {
  const redis = redisOf(this);
  const seen: string[] = [];
  for await (const key of redis.keys.scanIter({ match: pattern, count: 7 })) {
    seen.push(key);
    await redis.keys.delete(key);
  }
  this.store('scanned', seen);
});

Then('no key should match {string} in {word}', async function (this: ScenarioContext, pattern: string, _kind: string) {
  assert.deepEqual(await redisOf(this).keys.keys(pattern), []);
});

When('I delete the key {string} only if it equals {string} in {word}', async function (this: ScenarioContext, key: string, value: string, _kind: string) {
  setResult(this, await redisOf(this).keys.deleteIfEquals(key, value));
});

When(
  'I extend the key {string} to {int} milliseconds only if it equals {string} in {word}',
  async function (this: ScenarioContext, key: string, milliseconds: number, value: string, _kind: string) {
    setResult(this, await redisOf(this).keys.pexpireIfEquals(key, value, milliseconds));
  },
);

Then('the conditional key change should be applied', function (this: ScenarioContext) {
  assert.equal(resultOf<boolean>(this), true);
});

Then('the conditional key change should not be applied', function (this: ScenarioContext) {
  assert.equal(resultOf<boolean>(this), false);
});

async function increx(world: ScenarioContext, key: string, options: IncrExOptions): Promise<void> {
  setResult(world, await redisOf(world).strings.increx(key, options));
}

When(
  'I increx key {string} by {int} with upper bound {int} and expiry {int} seconds in {word}',
  async function (this: ScenarioContext, key: string, step: number, bound: number, seconds: number, _kind: string) {
    await increx(this, key, { byInt: step, uBound: bound, ex: seconds });
  },
);

When(
  'I increx key {string} by {int} with upper bound {int} saturating in {word}',
  async function (this: ScenarioContext, key: string, step: number, bound: number, _kind: string) {
    await increx(this, key, { byInt: step, uBound: bound, saturate: true });
  },
);

When(
  'I increx key {string} by {int} with lower bound {int} saturating in {word}',
  async function (this: ScenarioContext, key: string, step: number, bound: number, _kind: string) {
    await increx(this, key, { byInt: step, lBound: bound, saturate: true });
  },
);

When(
  'I increx key {string} by {int} with upper bound {int} in {word}',
  async function (this: ScenarioContext, key: string, step: number, bound: number, _kind: string) {
    await increx(this, key, { byInt: step, uBound: bound });
  },
);

When('I increx key {string} by the fraction {float} in {word}', async function (this: ScenarioContext, key: string, step: number, _kind: string) {
  await increx(this, key, { byFloat: step });
});

When('I increx key {string} with both an integer and a fractional step in {word}', async function (this: ScenarioContext, key: string, _kind: string) {
  await attempt(this, () => redisOf(this).strings.increx(key, { byInt: 1, byFloat: 1 }));
});

When('I increx key {string} with both expiry options in {word}', async function (this: ScenarioContext, key: string, _kind: string) {
  await attempt(this, () => redisOf(this).strings.increx(key, { ex: 1, px: 1 }));
});

Then('the increx counter should be {float}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<IncrExResult>(this)[0], expected);
});

Then('the increx applied increment should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<IncrExResult>(this)[1], expected);
});

When('I add {string} to the list {string} in {word}', async function (this: ScenarioContext, items: string, name: string, _kind: string) {
  await redisOf(this).lists.rpush(name, ...splitList(items));
});

When('I lpush {string} to list {string} in {word}', async function (this: ScenarioContext, items: string, name: string, _kind: string) {
  await redisOf(this).lists.lpush(name, ...splitList(items));
});

Then('the list {string} should have {int} items', async function (this: ScenarioContext, name: string, count: number) {
  assert.equal(await redisOf(this).lists.llen(name), count);
});

When('I fetch all items from the list {string} in {word}', async function (this: ScenarioContext, name: string, _kind: string) {
  setResult(this, await redisOf(this).lists.lrange(name, 0, -1));
});

Then('the list {string} should contain {string}', function (this: ScenarioContext, _name: string, expected: string) {
  assert.deepEqual(resultOf<string[]>(this), splitList(expected));
});

When('I lpop from list {string} in {word}', async function (this: ScenarioContext, name: string, _kind: string) {
  setResult(this, await redisOf(this).lists.lpop(name));
});

When('I rpop from list {string} in {word}', async function (this: ScenarioContext, name: string, _kind: string) {
  setResult(this, await redisOf(this).lists.rpop(name));
});

When('I lpop {int} items from list {string} in {word}', async function (this: ScenarioContext, count: number, name: string, _kind: string) {
  setResult(this, await redisOf(this).lists.lpop(name, count));
});

When('I rpop {int} items from list {string} in {word}', async function (this: ScenarioContext, count: number, name: string, _kind: string) {
  setResult(this, await redisOf(this).lists.rpop(name, count));
});

Then('the popped value should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(resultOf<string | null>(this), expected);
});

Then('the popped values should be {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(resultOf<string[]>(this), splitList(expected));
});

Then('there should be no popped value', function (this: ScenarioContext) {
  assert.equal(resultOf<unknown>(this), null);
});

When('I lrem {int} {string} from list {string} in {word}', async function (this: ScenarioContext, count: number, value: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).lists.lrem(name, count, value));
});

When('I lset index {int} to {string} in list {string} in {word}', async function (this: ScenarioContext, index: number, value: string, name: string, _kind: string) {
  const redis = redisOf(this);
  await attempt(this, () => redis.lists.lset(name, index, value));
});

When('I add {string} to the set {string} in {word}', async function (this: ScenarioContext, members: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).sets.sadd(name, ...splitList(members)));
});

Then('the set {string} should have {int} members', async function (this: ScenarioContext, name: string, count: number) {
  assert.equal(await redisOf(this).sets.scard(name), count);
});

When('I fetch all members of the set {string} in {word}', async function (this: ScenarioContext, name: string, _kind: string) {
  setResult(this, [...(await redisOf(this).sets.smembers(name))].sort());
});

Then('the set {string} should contain {string}', function (this: ScenarioContext, _name: string, expected: string) {
  assert.deepEqual(resultOf<string[]>(this), splitList(expected).sort());
});

When('I check if {string} is a member of set {string} in {word}', async function (this: ScenarioContext, member: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).sets.sismember(name, member));
});

Then('the set membership should be {word}', function (this: ScenarioContext, expected: string) {
  assert.equal(resultOf<boolean>(this), expected === 'true');
});

When('I remove {string} from set {string} in {word}', async function (this: ScenarioContext, member: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).sets.srem(name, member));
});

When('I spop from set {string} in {word}', async function (this: ScenarioContext, name: string, _kind: string) {
  setResult(this, await redisOf(this).sets.spop(name));
});

When('I union sets {string} and {string} in {word}', async function (this: ScenarioContext, first: string, second: string, _kind: string) {
  setResult(this, [...(await redisOf(this).sets.sunion(first, second))].sort());
});

Then('the set union should contain {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(resultOf<string[]>(this), splitList(expected).sort());
});

When(
  'I scan the set {string} for members matching {string} in {word}',
  async function (this: ScenarioContext, name: string, match: string, _kind: string) {
    const page = await redisOf(this).sets.sscan(name, '0', { match, count: 100 });
    setResult(this, page.items.sort());
  },
);

When(
  'I iterate the set {string} for members matching {string} in {word}',
  async function (this: ScenarioContext, name: string, match: string, _kind: string) {
    const members: string[] = [];
    for await (const member of redisOf(this).sets.sscanIter(name, { match })) members.push(member);
    setResult(this, members.sort());
  },
);

Then('the set scan should return {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(resultOf<string[]>(this), splitList(expected).sort());
});

When('I pop {int} members from the set {string} in {word}', async function (this: ScenarioContext, count: number, name: string, _kind: string) {
  setResult(this, (await redisOf(this).sets.spop(name, count)).length);
});

Then('the popped member count should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

When('I assign {string} to {string} in the hash {string} in {word}', async function (this: ScenarioContext, field: string, value: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).hashes.hset(name, field, value));
});

Then('the hash assignment should succeed', function (this: ScenarioContext) {
  assert.equal(resultOf<number>(this), 1);
});

When('I retrieve the {string} field from the hash {string} in {word}', async function (this: ScenarioContext, field: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).hashes.hget(name, field));
});

Then('the retrieved field value should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(resultOf<string | null>(this), expected);
});

When('I hset mapping {string} in hash {string} in {word}', async function (this: ScenarioContext, mapping: string, name: string, _kind: string) {
  await redisOf(this).hashes.hset(name, parseMapping(mapping));
});

Then('the hash {string} should have {int} fields', async function (this: ScenarioContext, name: string, count: number) {
  assert.equal(await redisOf(this).hashes.hlen(name), count);
});

When('I check if field {string} exists in hash {string} in {word}', async function (this: ScenarioContext, field: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).hashes.hexists(name, field));
});

Then('the hash field exists should be {word}', function (this: ScenarioContext, expected: string) {
  assert.equal(resultOf<boolean>(this), expected === 'true');
});

When('I hmget fields {string} from hash {string} in {word}', async function (this: ScenarioContext, fields: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).hashes.hmget(name, ...splitList(fields)));
});

Then('the hmget values should be {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(resultOf<(string | null)[]>(this), splitList(expected));
});

When('I fetch all fields from hash {string} in {word}', async function (this: ScenarioContext, name: string, _kind: string) {
  const redis = redisOf(this);
  this.store('hash-keys', (await redis.hashes.hkeys(name)).sort());
  this.store('hash-values', (await redis.hashes.hvals(name)).sort());
});

Then('the hash keys should be {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(this.require<string[]>('hash-keys'), splitList(expected).sort());
});

Then('the hash values should be {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(this.require<string[]>('hash-values'), splitList(expected).sort());
});

When('I delete field {string} from hash {string} in {word}', async function (this: ScenarioContext, field: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).hashes.hdel(name, field));
});

When('I read the whole hash {string} in {word}', async function (this: ScenarioContext, name: string, _kind: string) {
  setResult(this, await redisOf(this).hashes.hgetall(name));
});

Then('the whole hash should be {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(resultOf<Record<string, string>>(this), parseMapping(expected));
});

Then('the whole hash should be empty', function (this: ScenarioContext) {
  assert.deepEqual(resultOf<Record<string, string>>(this), {});
});

When('I list the values of hash {string} in {word}', async function (this: ScenarioContext, name: string, _kind: string) {
  setResult(this, (await redisOf(this).hashes.hvals(name)).sort());
});

Then('the hash value list should be {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(resultOf<string[]>(this), splitList(expected).sort());
});

When(
  'I increment the field {string} of hash {string} by {int} in {word}',
  async function (this: ScenarioContext, field: string, name: string, amount: number, _kind: string) {
    setResult(this, await redisOf(this).hashes.hincrBy(name, field, amount));
  },
);

Then('the hash increment result should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

function parseScores(text: string): Record<string, number> {
  return Object.fromEntries(Object.entries(parseMapping(text)).map(([member, score]) => [member, Number(score)]));
}

When('I zadd members {string} to sorted set {string} in {word}', async function (this: ScenarioContext, members: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zadd(name, parseScores(members)));
});

When(
  'I zadd members {string} to sorted set {string} with the option {string} in {word}',
  async function (this: ScenarioContext, members: string, name: string, option: string, _kind: string) {
    const options: ZAddOptions = { [option]: true, ch: true };
    setResult(this, await redisOf(this).sortedSets.zadd(name, parseScores(members), options));
  },
);

Then('the zadd added count should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

Then('the sorted set {string} should have {int} members', async function (this: ScenarioContext, name: string, count: number) {
  assert.equal(await redisOf(this).sortedSets.zcard(name), count);
});

When('I get zscore of {string} in sorted set {string} in {word}', async function (this: ScenarioContext, member: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zscore(name, member));
});

Then('the zscore should be {float}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

When('I get zrank of {string} in sorted set {string} in {word}', async function (this: ScenarioContext, member: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zrank(name, member));
});

Then('the zrank should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

When('I zrange sorted set {string} from {int} to {int} in {word}', async function (this: ScenarioContext, name: string, start: number, end: number, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zrange(name, start, end));
});

When(
  'I zrange sorted set {string} with scores from {int} to {int} in {word}',
  async function (this: ScenarioContext, name: string, start: number, end: number, _kind: string) {
    const scored = await redisOf(this).sortedSets.zrange(name, start, end, { withScores: true });
    setResult(this, scored.map((entry) => `${entry.member}=${entry.score}`).join(','));
  },
);

When('I zrevrange sorted set {string} from {int} to {int} in {word}', async function (this: ScenarioContext, name: string, start: number, end: number, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zrevrange(name, start, end));
});

When('I zrangebyscore sorted set {string} from {int} to {int} in {word}', async function (this: ScenarioContext, name: string, min: number, max: number, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zrangebyscore(name, min, max));
});

When('I zrangebyscore sorted set {string} from {string} to {string} in {word}', async function (this: ScenarioContext, name: string, min: string, max: string, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zrangebyscore(name, min, max));
});

Then('the zrange members should be {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(resultOf<string[]>(this), splitList(expected));
});

When('I zcount sorted set {string} from {int} to {int} in {word}', async function (this: ScenarioContext, name: string, min: number, max: number, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zcount(name, min, max));
});

Then('the zcount should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

When('I zincrby {int} {string} in sorted set {string} in {word}', async function (this: ScenarioContext, amount: number, member: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zincrby(name, amount, member));
});

When('I zrem {string} from sorted set {string} in {word}', async function (this: ScenarioContext, member: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zrem(name, member));
});

When('I zpopmax from sorted set {string} in {word}', async function (this: ScenarioContext, name: string, _kind: string) {
  setResult(this, (await redisOf(this).sortedSets.zpopmax(name)).map((entry) => entry.member));
});

When('I zpopmin {int} from sorted set {string} in {word}', async function (this: ScenarioContext, count: number, name: string, _kind: string) {
  setResult(this, (await redisOf(this).sortedSets.zpopmin(name, count)).map((entry) => entry.member));
});

Then('the zpop result should be {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(resultOf<string[]>(this), splitList(expected));
});

When(
  'I zunion {string} and {string} with aggregate {string} in {word}',
  async function (this: ScenarioContext, first: string, second: string, aggregate: 'SUM' | 'MIN' | 'MAX', _kind: string) {
    const scored = await redisOf(this).sortedSets.zunion([first, second], { withScores: true, aggregate });
    setResult(this, scored.map((entry) => `${entry.member}=${entry.score}`).join(','));
  },
);

When(
  'I zinter {string} and {string} with aggregate {string} in {word}',
  async function (this: ScenarioContext, first: string, second: string, aggregate: 'SUM' | 'MIN' | 'MAX', _kind: string) {
    const scored = await redisOf(this).sortedSets.zinter([first, second], { withScores: true, aggregate });
    setResult(this, scored.map((entry) => `${entry.member}=${entry.score}`).join(','));
  },
);

Then('the zrange scored members should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(resultOf<string>(this), expected);
});

When('I query every cluster operation in {word}', async function (this: ScenarioContext, _kind: string) {
  const { cluster } = redisOf(this);
  setResult(this, [
    await cluster.clusterInfo(),
    await cluster.clusterNodes(),
    await cluster.clusterSlots(),
    await cluster.clusterKeySlot('k'),
    await cluster.clusterCountKeysInSlot(1),
    await cluster.clusterGetKeysInSlot(1, 5),
  ]);
});

Then('the cluster operations should report no cluster data', function (this: ScenarioContext) {
  assert.deepEqual(resultOf<unknown[]>(this), [null, null, null, null, null, null]);
});

Then('the key slot of {string} should be {int}', function (this: ScenarioContext, key: string, expected: number) {
  assert.equal(keySlot(key), expected);
});

Then('the key slot of {string} should equal the key slot of {string}', function (this: ScenarioContext, first: string, second: string) {
  assert.equal(keySlot(first), keySlot(second));
});

Then('the key slot of {string} should be in the valid range', function (this: ScenarioContext, key: string) {
  const slot = keySlot(key);
  assert.ok(Number.isInteger(slot) && slot >= 0 && slot <= 16383);
});

When('I publish {string} to channel {string} in {word}', async function (this: ScenarioContext, message: string, channel: string, _kind: string) {
  setResult(this, await redisOf(this).pubsub.publish(channel, message));
});

Then('the publish count should be at least {int}', function (this: ScenarioContext, minimum: number) {
  assert.ok(resultOf<number>(this) >= minimum);
});

When('I subscribe to channel {string} in {word}', async function (this: ScenarioContext, channel: string, _kind: string) {
  const messages: string[] = [];
  this.store('messages', messages);
  const subscription = await redisOf(this).pubsub.subscribe(channel, (message) => messages.push(message));
  this.store('subscription', subscription);
  this.onCleanup(() => subscription.unsubscribe());
});

When('I subscribe to the pattern {string} in {word}', async function (this: ScenarioContext, pattern: string, _kind: string) {
  const messages: string[] = [];
  this.store('messages', messages);
  const subscription = await redisOf(this).pubsub.psubscribe(pattern, (message, channel, matched) =>
    messages.push(`${matched}|${channel}:${message}`),
  );
  this.store('subscription', subscription);
  this.onCleanup(() => subscription.unsubscribe());
});

Then('the subscribed message should be {string}', async function (this: ScenarioContext, expected: string) {
  const messages = this.require<string[]>('messages');
  await eventually(() => (messages.length > 0 ? true : undefined), { description: 'a published message' });
  assert.equal(messages[0], expected);
});

When('I unsubscribe in {word}', async function (this: ScenarioContext, _kind: string) {
  await this.require<{ unsubscribe(): Promise<void> }>('subscription').unsubscribe();
});

Then('no further message should arrive', async function (this: ScenarioContext) {
  await sleep(100);
  assert.equal(this.require<string[]>('messages').length, 1);
});

function describePipelineResult(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  return String(value);
}

When(
  'I run pipeline setting {string} to {string} and incrementing {string} by {int} in {word}',
  async function (this: ScenarioContext, key: string, value: string, counter: string, amount: number, _kind: string) {
    const results = await redisOf(this).getPipeline().set(key, value).incrBy(counter, amount).get(key).exec();
    setResult(this, results.map(describePipelineResult).join(', '));
  },
);

Then('the pipeline results should be {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(splitList(resultOf<string>(this)), splitList(expected));
});

When('I run a pipeline across every resource in {word}', async function (this: ScenarioContext, _kind: string) {
  const results = await redisOf(this)
    .getPipeline()
    .set('bdd-pipe-1', 'v')
    .get('bdd-pipe-1')
    .incrBy('bdd-pipe-cnt', 3)
    .hset('bdd-pipe-h', { a: 1 })
    .hget('bdd-pipe-h', 'a')
    .sadd('bdd-pipe-s', 'x', 'y')
    .rpush('bdd-pipe-l', 'a')
    .lpush('bdd-pipe-l', 'b')
    .zadd('bdd-pipe-z', { m: 2 })
    .expire('bdd-pipe-1', 100)
    .exec();
  setResult(this, results.map(String).join(','));
});

Then('the mixed pipeline results should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(resultOf<string>(this), expected);
});

When('I run a pipeline without a transaction in {word}', async function (this: ScenarioContext, _kind: string) {
  const redis = redisOf(this);
  await redis.strings.set('bdd-plain-x', '1');
  const results = await redis
    .getPipeline(false)
    .delete('bdd-plain-x')
    .srem('bdd-plain-s', 'a')
    .zrem('bdd-plain-z', 'a')
    .hdel('bdd-plain-h', 'f')
    .exec();
  setResult(this, results.map(String).join(','));
});

Then('the plain pipeline results should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(resultOf<string>(this), expected);
});

When('I run a pipeline that increments the non-numeric key {string} in {word}', async function (this: ScenarioContext, key: string, _kind: string) {
  const redis = redisOf(this);
  await redis.strings.set(key, 'text');
  await attempt(this, () => redis.getPipeline().incrBy(key).exec());
});

When('I run the health check named {string} in {word}', async function (this: ScenarioContext, name: string, _kind: string) {
  this.store('health', await redisOf(this).check(name));
});

When('I run the health check against an unreachable Redis server', async function (this: ScenarioContext) {
  this.store('health', await unreachableAdapter(this).check());
});

Then('the health check {string} should be {string}', function (this: ScenarioContext, name: string, status: string) {
  assert.equal(this.require<RedisHealthResult>('health')[name]?.status, status);
});

When('I set the config {string} to {string} in {word}', async function (this: ScenarioContext, name: string, value: string, _kind: string) {
  setResult(this, await redisOf(this).configSet(name, value));
});

Then('the config read of {string} should be {string} in {word}', async function (this: ScenarioContext, name: string, expected: string, _kind: string) {
  assert.deepEqual(await redisOf(this).configGet(name), { [name]: expected });
});

When('I flush the database in {word}', async function (this: ScenarioContext, _kind: string) {
  setResult(this, await redisOf(this).flushDb());
});

When('I read a key from an unreachable Redis server', async function (this: ScenarioContext) {
  const adapter = unreachableAdapter(this);
  await attempt(this, async () => {
    await adapter.connect();
    return adapter.strings.get('bdd-key');
  });
});

When('I close the {word} adapter directly', async function (this: ScenarioContext, _kind: string) {
  await adapterOf(this).close();
});

Then('the client connection should be closed', async function (this: ScenarioContext) {
  const { client } = adapterOf(this);
  await eventually(() => (client.status === 'end' ? true : undefined), { description: 'the client to end' });
});

When(
  'I connect with protocol {int} and the client name {string} and {int} retry attempts',
  async function (this: ScenarioContext, protocol: number, name: string, retries: number) {
    const config = containerConfig();
    config.PROTOCOL = protocol;
    config.CLIENT_NAME = name;
    config.RETRY.ATTEMPTS = retries;
    const adapter = new RedisAdapter(config);
    await adapter.connect();
    this.store('second', adapter);
    this.onCleanup(() => adapter.close());
  },
);

Then('the server should report the client name {string}', async function (this: ScenarioContext, expected: string) {
  const adapter = this.require<RedisAdapter>('second');
  assert.equal(await adapter.client.call('CLIENT', 'GETNAME'), expected);
});

Then(
  'the client should use protocol {int} and at most {int} retries per request',
  function (this: ScenarioContext, protocol: number, retries: number) {
    const { options } = this.require<RedisAdapter>('second').client as unknown as {
      options: { protocol?: number; maxRetriesPerRequest?: number | null };
    };
    assert.equal(options.protocol, protocol);
    assert.equal(options.maxRetriesPerRequest, retries);
  },
);

Then('a value stored through that connection should be readable', async function (this: ScenarioContext) {
  const adapter = this.require<RedisAdapter>('second');
  await adapter.strings.set('bdd-resp2-key', 'ok');
  assert.equal(await adapter.strings.get('bdd-resp2-key'), 'ok');
  await adapter.keys.delete('bdd-resp2-key');
});

When('I create a Redis {word} config with the node {string}', function (this: ScenarioContext, mode: string, node: string) {
  const config = new RedisConfigSection();
  if (mode === 'sentinel') {
    config.MODE = RedisMode.Sentinel;
    config.SENTINEL.SERVICE_NAME = 'mymaster';
    config.SENTINEL.NODES = [node];
  } else {
    config.MODE = RedisMode.Cluster;
    config.CLUSTER.NODES = [node];
  }
  this.store('config-issues', config.validate());
});

When('I create a Redis config with a client certificate but no key', function (this: ScenarioContext) {
  const config = new RedisConfigSection();
  config.TLS.IS_ENABLED = true;
  config.TLS.CERTFILE = 'client.crt';
  this.store('config-issues', config.TLS.validate());
});

When('I create a Redis config with a CA bundle while TLS is disabled', function (this: ScenarioContext) {
  const config = new RedisConfigSection();
  config.TLS.CA_CERTS = 'ca.crt';
  this.store('config-issues', config.TLS.validate());
});

Then('the Redis config should be rejected', function (this: ScenarioContext) {
  assert.ok(this.require<string[]>('config-issues').length > 0);
});

When('I create a Redis config with the password {string}', function (this: ScenarioContext, password: string) {
  const config = new RedisConfigSection();
  config.PASSWORD = password;
  this.store('config', config);
});

Then('the serialized Redis config should not contain {string}', function (this: ScenarioContext, secret: string) {
  assert.ok(!JSON.stringify(this.require<RedisConfigSection>('config')).includes(secret));
});

Then('the Redis config should still hold the password', function (this: ScenarioContext) {
  assert.equal(this.require<RedisConfigSection>('config').PASSWORD, 's3cr3t-pw');
});

Given('a configured mock in cluster mode', async function (this: ScenarioContext) {
  await connectAdapter(this, 'mock', (config) => {
    config.MODE = RedisMode.Cluster;
    config.CLUSTER.NODES = ['localhost:7000'];
  });
});

When('I advance the mock clock by {int} seconds', function (this: ScenarioContext, seconds: number) {
  mockOf(this).advanceTime(seconds * 1000);
});

Then('the key {string} should still exist in the mock', async function (this: ScenarioContext, key: string) {
  assert.equal(await redisOf(this).keys.exists(key), 1);
});

Then('the key {string} should be gone from the mock', async function (this: ScenarioContext, key: string) {
  assert.equal(await redisOf(this).keys.exists(key), 0);
  assert.equal(await redisOf(this).strings.get(key), null);
});

Then('the mock should hold {int} keys', function (this: ScenarioContext, expected: number) {
  assert.equal(mockOf(this).size, expected);
});

When('I ask the mock cluster for the key slot of {string}', async function (this: ScenarioContext, key: string) {
  setResult(this, await redisOf(this).cluster.clusterKeySlot(key));
});

When('I ask the mock cluster to count the keys in the slot of {string}', async function (this: ScenarioContext, key: string) {
  const cluster = redisOf(this).cluster;
  const slot = await cluster.clusterKeySlot(key);
  setResult(this, await cluster.clusterCountKeysInSlot(slot ?? -1));
});

When('I ask the mock cluster for the keys in the slot of {string}', async function (this: ScenarioContext, key: string) {
  const cluster = redisOf(this).cluster;
  const slot = await cluster.clusterKeySlot(key);
  setResult(this, ((await cluster.clusterGetKeysInSlot(slot ?? -1, 10)) ?? []).sort());
});

Then('the mock cluster answer should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

Then('the mock cluster keys should be {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(resultOf<string[]>(this), expected.split(',').map((key) => key.trim()).sort());
});

When('I read the mock cluster topology', async function (this: ScenarioContext) {
  const { cluster } = redisOf(this);
  this.store('topology', {
    info: await cluster.clusterInfo(),
    nodes: await cluster.clusterNodes(),
    slots: await cluster.clusterSlots(),
  });
});

Then(
  'the mock cluster state should be {string} with {int} node covering slots {int} to {int}',
  function (this: ScenarioContext, state: string, count: number, start: number, end: number) {
    const topology = this.require<{
      info: Record<string, string>;
      nodes: unknown[];
      slots: { start: number; end: number }[];
    }>('topology');
    assert.equal(topology.info['cluster_state'], state);
    assert.equal(topology.nodes.length, count);
    assert.deepEqual([topology.slots[0]?.start, topology.slots[0]?.end], [start, end]);
  },
);

Then('the mock health check should report the mode {string}', function (this: ScenarioContext, mode: string) {
  assert.equal(this.require<RedisHealthResult>('health')['cache']?.mode, mode);
});

When('I close the mock', async function (this: ScenarioContext) {
  await redisOf(this).close();
});

Then('no message should have been delivered', function (this: ScenarioContext) {
  assert.deepEqual(this.require<string[]>('messages'), []);
});

Given('a Nest application importing RedisModule for testing', async function (this: ScenarioContext) {
  const module = await Test.createTestingModule({ imports: [RedisModule.forTesting()] }).compile();
  const app = await module.init();
  this.store('app', app);
  this.onCleanup(() => app.close());
});

Then(
  'the testing application should provide the mock through the Redis port and the resource ports',
  function (this: ScenarioContext) {
    const app = this.require<INestApplicationContext>('app');
    const mock = app.get(RedisMock);
    assert.equal(app.get(RedisPort), mock);
    assert.equal(app.get(KeysPort), mock.keys);
    assert.equal(app.get(StringsPort), mock.strings);
    assert.equal(app.get(ClusterPort), mock.cluster);
  },
);

When(
  'the testing application caches a value and takes a lock and consumes a rate limit',
  async function (this: ScenarioContext) {
    const app = this.require<INestApplicationContext>('app');
    const cache = app.get(CacheService);
    await cache.set('bdd-cached', { answer: 42 });
    const lock = app.get(DistributedLock);
    const handle = await lock.acquire('bdd-lock');
    const contender = await lock.tryAcquire('bdd-lock');
    await handle.release();
    const limiter = app.get(RateLimiter);
    const first = await limiter.consume('bdd-client', perMinute(1));
    const second = await limiter.consume('bdd-client', perMinute(1));
    this.store('testing-outcome', {
      cached: await cache.get('bdd-cached'),
      contender,
      firstAllowed: first.allowed,
      secondAllowed: second.allowed,
    });
  },
);

Then('the cache, the lock and the rate limiter should work against the mock', function (this: ScenarioContext) {
  assert.deepEqual(this.require('testing-outcome'), {
    cached: { answer: 42 },
    contender: null,
    firstAllowed: true,
    secondAllowed: false,
  });
});

function parseArgument(token: string): unknown {
  if (/^-?\d+$/.test(token)) return Number(token);
  if (token.includes('=')) {
    return Object.fromEntries(
      token.split(',').map((pair) => {
        const [name = '', value = ''] = pair.split('=');
        return [name, Number(value)];
      }),
    );
  }
  return token;
}

function render(reply: unknown): string {
  return JSON.stringify(reply instanceof Set ? [...reply].sort((a, b) => String(a).localeCompare(String(b))) : reply);
}

async function execute(world: ScenarioContext, command: string): Promise<string> {
  const [target = '', ...tokens] = command.split(' ');
  const [resource = '', method = ''] = target.split('.');
  const holder = (redisOf(world) as unknown as Record<string, Record<string, (...args: unknown[]) => Promise<unknown>>>)[resource];
  const operation = holder?.[method];
  assert.ok(operation, `unknown mock command ${target}`);
  return render(await operation.apply(holder, tokens.map(parseArgument)));
}

When('I execute these mock commands in order', async function (this: ScenarioContext, table: DataTable) {
  for (const row of table.hashes()) {
    assert.equal(await execute(this, row['command'] ?? ''), row['reply'], `reply of ${row['command']}`);
  }
});

When('I execute the mock command {string}', async function (this: ScenarioContext, command: string) {
  setResult(this, await execute(this, command));
});

Then('the mock reply should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(resultOf<string>(this), expected);
});
