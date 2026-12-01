import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { attempt, parseMapping, redisOf, resultOf, setResult, splitList } from '../support/redis-context.js';
import type { ScenarioContext } from '../support/world.js';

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
