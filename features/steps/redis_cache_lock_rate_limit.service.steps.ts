import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { CacheService } from '@archinest/redis';
import { attempt, connectAdapter, redisOf, resultOf, setResult, unreachableAdapter } from '../support/redis-context.js';
import type { ScenarioContext } from '../support/world.js';

function cacheOf(world: ScenarioContext): CacheService {
  return world.require<CacheService>('cache');
}

Given(
  'a cache service with the prefix {string} and a default TTL of {int} seconds',
  async function (this: ScenarioContext, prefix: string, ttl: number) {
    const adapter = await connectAdapter(this, 'container');
    this.store('cache', new CacheService(adapter, { keyPrefix: prefix, defaultTtlSeconds: ttl }));
  },
);

Given(
  'a cache service with a jitter ratio of {float} and a default TTL of {int} seconds',
  async function (this: ScenarioContext, ratio: number, ttl: number) {
    const adapter = await connectAdapter(this, 'container');
    this.store('cache', new CacheService(adapter, { ttlJitterRatio: ratio, defaultTtlSeconds: ttl }));
  },
);

Given('a cache service over an unreachable Redis server that fails {word}', function (this: ScenarioContext, mode: string) {
  this.store('cache', new CacheService(unreachableAdapter(this), { failOpen: mode === 'open' }));
});

When(/^I set the cache entry "([^"]*)" to the JSON (.+) without a TTL$/, async function (this: ScenarioContext, key: string, json: string) {
  await cacheOf(this).set(key, JSON.parse(json), null);
});

When(
  /^I set the cache entry "([^"]*)" to the JSON ((?!.* without a TTL$).+)$/,
  async function (this: ScenarioContext, key: string, json: string) {
    await cacheOf(this).set(key, JSON.parse(json));
  },
);

Then(/^the cache entry "([^"]*)" should read back as (.+)$/, async function (this: ScenarioContext, key: string, json: string) {
  const value = await cacheOf(this).get(key);
  assert.equal(value === undefined ? 'undefined' : JSON.stringify(value), json);
});

Then(
  'the raw Redis key {string} should exist with a TTL between {int} and {int} seconds',
  async function (this: ScenarioContext, key: string, low: number, high: number) {
    const ttl = await redisOf(this).keys.ttl(key);
    assert.ok(ttl >= low && ttl <= high, `ttl ${ttl} is outside ${low}..${high}`);
  },
);

Then('the raw Redis key {string} should have no expiry', async function (this: ScenarioContext, key: string) {
  assert.equal(await redisOf(this).keys.ttl(key), -1);
});

Then('the raw Redis key {string} should not exist', async function (this: ScenarioContext, key: string) {
  assert.equal(await redisOf(this).keys.exists(key), 0);
});

When('the raw Redis key {string} holds the text {string}', async function (this: ScenarioContext, key: string, text: string) {
  await redisOf(this).strings.set(key, text);
});

Then('the cache should report that {string} exists', async function (this: ScenarioContext, key: string) {
  assert.equal(await cacheOf(this).exists(key), true);
});

Then('the cache should report that {string} does not exist', async function (this: ScenarioContext, key: string) {
  assert.equal(await cacheOf(this).exists(key), false);
});

Then('the cache entry {string} should not exist', async function (this: ScenarioContext, key: string) {
  assert.equal(await cacheOf(this).exists(key), false);
});

When('I delete the cache entry {string}', async function (this: ScenarioContext, key: string) {
  setResult(this, await cacheOf(this).delete(key));
});

When('I delete the cache entries matching {string}', async function (this: ScenarioContext, pattern: string) {
  setResult(this, await cacheOf(this).deleteByPattern(pattern));
});

Then('the cache delete should have removed {int} entries', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

When(
  'I get or set the cache entry {string} with a loader returning {int}',
  async function (this: ScenarioContext, key: string, value: number) {
    let runs = this.get<number>('loader-runs') ?? 0;
    const loaded = await cacheOf(this).getOrSet(key, () => {
      runs += 1;
      return value;
    });
    this.store('loader-runs', runs);
    setResult(this, loaded);
  },
);

When(
  'I get or set the cache entry {string} with a loader returning {int} that should not be cached',
  async function (this: ScenarioContext, key: string, value: number) {
    setResult(this, await cacheOf(this).getOrSet(key, () => value, { shouldCache: () => false }));
  },
);

Then('the cache loader should have run {int} times', function (this: ScenarioContext, expected: number) {
  assert.equal(this.require<number>('loader-runs'), expected);
});

Then('the loaded cache value should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

When('I read and write the cache entry {string}', async function (this: ScenarioContext, key: string) {
  const cache = cacheOf(this);
  await attempt(this, async () => {
    await cache.set(key, { value: 1 });
    return cache.get(key);
  });
});

Then('the cache outcome should be {string}', function (this: ScenarioContext, expected: string) {
  const error = this.get<Error>('error');
  const outcome = error === undefined ? 'continues uncached' : error.constructor.name.startsWith('Cache') ? 'CacheError' : error.name;
  assert.equal(outcome, expected);
  if (error === undefined) assert.equal(resultOf<unknown>(this), undefined);
});
