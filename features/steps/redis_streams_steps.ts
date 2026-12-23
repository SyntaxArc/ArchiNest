import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type { StreamBatch, StreamEntry } from '@archinest/redis';
import type { ScenarioContext } from '../scenario_context.js';
import { sleep } from '../test_helpers.js';
import { parseMapping, redisOf } from './redis_adapter_steps.js';

function kinds(entries: StreamEntry[]): (string | undefined)[] {
  return entries.map((entry) => entry.fields?.['kind']);
}

function received(world: ScenarioContext, consumer: string): StreamEntry[] {
  return world.require<StreamEntry[]>(`stream:${consumer}`);
}

Given(
  'a consumer group {string} on the stream {string} in {word}',
  async function (this: ScenarioContext, group: string, stream: string, _kind: string) {
    assert.equal(await redisOf(this).streams.xgroupCreate(stream, group, '0', { mkStream: true }), true);
  },
);

When(
  'I append the entries {string} and {string} to the stream {string} in {word}',
  async function (this: ScenarioContext, first: string, second: string, stream: string, _kind: string) {
    const redis = redisOf(this);
    await redis.streams.xadd(stream, parseMapping(first));
    await redis.streams.xadd(stream, parseMapping(second));
  },
);

Then(
  'reading the stream {string} from the start in {word} should return the kinds {string}',
  async function (this: ScenarioContext, stream: string, _kind: string, expected: string) {
    const [batch] = await redisOf(this).streams.xread({ [stream]: '0' });
    assert.deepEqual(kinds(batch?.entries ?? []), expected.split(','));
    assert.deepEqual(kinds(await redisOf(this).streams.xrange(stream)), expected.split(','));
  },
);

Then(
  'the stream {string} in {word} should have {int} entries',
  async function (this: ScenarioContext, stream: string, _kind: string, count: number) {
    assert.equal(await redisOf(this).streams.xlen(stream), count);
  },
);

When(
  'I trim the stream {string} to {int} entry in {word}',
  async function (this: ScenarioContext, stream: string, length: number, _kind: string) {
    await redisOf(this).streams.xtrim(stream, length);
  },
);

When(
  'the consumer {string} of {string} reads {int} entry of {string} from {word}',
  async function (this: ScenarioContext, consumer: string, group: string, count: number, stream: string, _kind: string) {
    const [batch] = await redisOf(this).streams.xreadgroup(group, consumer, { [stream]: '>' }, { count });
    this.store(`stream:${consumer}`, batch?.entries ?? []);
  },
);

Then('the consumer {string} should have received {string}', function (this: ScenarioContext, consumer: string, expected: string) {
  assert.deepEqual(kinds(received(this, consumer)), [expected]);
});

Then(
  'the group {string} of {string} should have {int} pending entries in {word}',
  async function (this: ScenarioContext, group: string, stream: string, count: number, _kind: string) {
    const summary = await redisOf(this).streams.xpending(stream, group);
    assert.equal(summary.count, count);
    assert.equal((await redisOf(this).streams.xpendingRange(stream, group)).length, count);
  },
);

When(
  'the consumer {string} acknowledges its entries of {string} for {string} in {word}',
  async function (this: ScenarioContext, consumer: string, stream: string, group: string, _kind: string) {
    const ids = received(this, consumer).map((entry) => entry.id);
    assert.equal(await redisOf(this).streams.xack(stream, group, ...ids), ids.length);
  },
);

When(
  'the consumer {string} claims the pending entries of {string} on {string} in {word}',
  async function (this: ScenarioContext, consumer: string, group: string, stream: string, _kind: string) {
    const claimed = await redisOf(this).streams.xautoclaim(stream, group, consumer, 0);
    this.store(`stream:${consumer}`, claimed.entries);
  },
);

When('a blocking read waits on the stream {string} of {word}', async function (this: ScenarioContext, stream: string, _kind: string) {
  this.store('stream-pending', redisOf(this).streams.xread({ [stream]: '$' }, { block: 5000 }));
  await sleep(300);
});

Then('the blocking read should return the kind {string}', async function (this: ScenarioContext, expected: string) {
  const [batch] = await this.require<Promise<StreamBatch[]>>('stream-pending');
  assert.equal(kinds(batch?.entries ?? [])[0], expected);
});
