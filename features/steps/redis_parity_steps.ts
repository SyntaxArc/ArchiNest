import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CacheUnavailableError, RedisConfigSection } from '@archinest/core';
import { RedisAdapter, RedisWatchError } from '@archinest/redis';
import { Then, When } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { attempt, redisOf, resultOf, setResult } from './redis_adapter_steps.js';

When('I combine two sorted sets with the COUNT aggregator in {word}', async function (this: ScenarioContext, _kind: string) {
  const sets = redisOf(this).sortedSets;
  const keys = ['{bdd-count}a', '{bdd-count}b'];
  await sets.zadd('{bdd-count}a', { a: 1, b: 2 });
  await sets.zadd('{bdd-count}b', { b: 3, c: 4 });
  setResult(this, {
    union: await sets.zunion(keys, { aggregate: 'COUNT', withScores: true }),
    intersection: await sets.zinter(keys, { aggregate: 'COUNT', withScores: true }),
  });
});

Then('each member scores the number of sets that hold it', function (this: ScenarioContext) {
  assert.deepEqual(resultOf(this), {
    union: [
      { member: 'a', score: 1 },
      { member: 'c', score: 1 },
      { member: 'b', score: 2 },
    ],
    intersection: [{ member: 'b', score: 2 }],
  });
});

When('I increment a score with ZADD INCR and replace a string with SET GET in {word}', async function (this: ScenarioContext, _kind: string) {
  const redis = redisOf(this);
  await redis.strings.set('bdd-get', 'one');
  setResult(this, [
    await redis.sortedSets.zadd('bdd-incr', { a: 2 }, { incr: true }),
    await redis.sortedSets.zadd('bdd-incr', { a: 3 }, { incr: true }),
    await redis.strings.set('bdd-get', 'two', { get: true }),
    await redis.strings.get('bdd-get'),
  ]);
});

Then('the new score and the previous value are returned', function (this: ScenarioContext) {
  assert.deepEqual(resultOf(this), [2, 5, 'one', 'two']);
});

When('I exercise the Redis set member expiration commands in {word}', async function (this: ScenarioContext, _kind: string) {
  const { sets } = redisOf(this);
  await sets.saddex('bdd-members', ['short', 'kept'], { ex: 60 });
  setResult(this, {
    lengthened: await sets.sexpire('bdd-members', 90, ['short', 'missing'], { gt: true }),
    persisted: await sets.spersist('bdd-members', 'kept'),
    lifetimes: await sets.sttl('bdd-members', 'short', 'kept'),
    expired: await sets.spexpire('bdd-members', 0, ['short']),
    left: [...(await sets.smembers('bdd-members'))],
  });
});

Then("Redis reports each member's expiration and preserves the persistent members", function (this: ScenarioContext) {
  assert.deepEqual(resultOf(this), { lengthened: [1, -2], persisted: [1], lifetimes: [90, -1], expired: [2], left: ['kept'] });
});

When('I move sorted set members by rank, score and name in {word}', async function (this: ScenarioContext, _kind: string) {
  const sets = redisOf(this).sortedSets;
  const [source, destination] = ['{bdd-move}a', '{bdd-move}b'];
  await sets.zadd(source, { a: 1, b: 2, c: 3 });
  await sets.zmove(source, destination, 'MIN');
  await sets.zmove(source, destination, { min: 2, max: 2 });
  await sets.zmovemember(source, destination, ['c']);
  setResult(this, await sets.zrange(destination, 0, -1, { withScores: true }));
});

Then('all members arrive in the destination with their original scores', function (this: ScenarioContext) {
  assert.deepEqual(resultOf(this), [
    { member: 'a', score: 1 },
    { member: 'b', score: 2 },
    { member: 'c', score: 3 },
  ]);
});

When('I move a list batch and count overlapping sets through the Redis adapter in {word}', async function (this: ScenarioContext, _kind: string) {
  const redis = redisOf(this);
  await redis.lists.rpush('{bdd-batch}a', 'one', 'two', 'three');
  const moved = await redis.lists.lmovem('{bdd-batch}a', '{bdd-batch}b', 'LEFT', 'RIGHT', { count: 2, ordering: 'BULK' });
  await redis.sets.sadd('{bdd-batch}s', 'first', 'shared');
  await redis.sets.sadd('{bdd-batch}t', 'shared', 'last');
  const keys = ['{bdd-batch}s', '{bdd-batch}t'];
  setResult(this, [moved, await redis.sets.sdiffcard(keys), await redis.sets.sunioncard(keys)]);
});

Then('the batch move and set counts match the stored values', function (this: ScenarioContext) {
  assert.deepEqual(resultOf(this), [['one', 'two'], 1, 3]);
});

When('I inspect bit positions, eviction flags, client records and sketch creation in {word}', async function (this: ScenarioContext, _kind: string) {
  const redis = redisOf(this);
  await redis.strings.set('bdd-bits', 'A');
  setResult(this, [
    await redis.strings.bitRangeIntArray('bdd-bits', 0, 7, { unit: 'BIT' }),
    await redis.keys.blessSet('bdd-bits', 'NO-EVICT'),
    await redis.keys.blessGet('bdd-bits'),
    (await redis.clientList()).length > 0,
    await redis.cmsInitByDim('bdd-sketch', 12, 5, { cellSize: 1 }),
  ]);
});

Then('Redis returns the expected positions, flags, client and sketch', function (this: ScenarioContext) {
  assert.deepEqual(resultOf(this), [[1, 7], 1, ['NO-EVICT'], true, true]);
});

When('I queue commands of several resources in one pipeline in {word}', async function (this: ScenarioContext, _kind: string) {
  const pipeline = redisOf(this).getPipeline();
  void pipeline.sets.sadd('{bdd-queue}s', 'a', 'b');
  void pipeline.sortedSets.zadd('{bdd-queue}z', { m: 1 });
  const popped = pipeline.sortedSets.zpopmin('{bdd-queue}z');
  const replies = await pipeline.exec();
  setResult(this, [replies.length, replies[0], await popped]);
});

Then('the pipeline replies come back in order with their adapter types', function (this: ScenarioContext) {
  assert.deepEqual(resultOf(this), [3, 2, [{ member: 'm', score: 1 }]]);
});

When('I increment a watched counter in a transaction in {word}', async function (this: ScenarioContext, _kind: string) {
  const redis = redisOf(this);
  await redis.strings.set('bdd-watched', '1');
  await redis.watch('bdd-watched', async (watched) => {
    const current = Number(await watched.strings.get('bdd-watched'));
    return await watched.multi().set('bdd-watched', current + 1).exec();
  });
  setResult(this, await redis.strings.get('bdd-watched'));
});

Then('the watched counter holds {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(resultOf(this), expected);
});

When('another client writes the watched key before the transaction in {word}', async function (this: ScenarioContext, _kind: string) {
  const redis = redisOf(this);
  await redis.strings.set('bdd-raced', '1');
  await attempt(this, () =>
    redis.watch('bdd-raced', async (watched) => {
      await redis.strings.set('bdd-raced', '5');
      return await watched.multi().set('bdd-raced', '2').exec();
    }),
  );
  setResult(this, await redis.strings.get('bdd-raced'));
});

Then('the transaction is dropped and the other write stays', function (this: ScenarioContext) {
  assert.ok(this.require('error') instanceof RedisWatchError);
  assert.equal(resultOf(this), '5');
});

When('I write bytes that are not text in {word}', async function (this: ScenarioContext, _kind: string) {
  const redis = redisOf(this);
  const bytes = Buffer.from([0x00, 0xff, 0xfe]);
  await redis.strings.set('bdd-bytes', bytes);
  await redis.hashes.hset('bdd-bytes-h', 'field', bytes);
  setResult(this, [await redis.strings.getBuffer('bdd-bytes'), await redis.hashes.hgetBuffer('bdd-bytes-h', 'field')]);
});

Then('the same bytes are read back', function (this: ScenarioContext) {
  const bytes = Buffer.from([0x00, 0xff, 0xfe]);
  assert.deepEqual(resultOf(this), [bytes, bytes]);
});

When('I connect to a missing Redis Unix socket with fail fast enabled', async function (this: ScenarioContext) {
  const config = new RedisConfigSection();
  config.UNIX_SOCKET_PATH = join(tmpdir(), `missing-${process.pid}.sock`);
  config.RETRY.ATTEMPTS = 4;
  config.RETRY.BACKOFF_BASE = 1;
  config.RETRY.BACKOFF_CAP = 1;
  config.RETRY.FAIL_FAST_MISSING_SOCKET = true;
  const adapter = new RedisAdapter(config);
  this.onCleanup(() => adapter.close());
  const started = performance.now();
  await attempt(this, () => adapter.connect().then(() => adapter.ping()));
  setResult(this, performance.now() - started);
});

Then('the connection is refused without waiting for retries', function (this: ScenarioContext) {
  assert.ok(this.require('error') instanceof CacheUnavailableError, String(this.require('error')));
  assert.ok(resultOf<number>(this) < 900);
});
