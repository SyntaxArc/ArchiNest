import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { attempt, connectAdapter, redisOf, resultOf, setResult, splitList } from '../support/redis-context.js';
import type { ScenarioContext } from '../support/world.js';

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
