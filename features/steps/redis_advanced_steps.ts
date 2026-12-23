import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { HybridQueryDto, IndexSchemaDto } from '@archinest/core';
import type { HybridResult } from '@archinest/core';
import { RedisAdapter } from '@archinest/redis';
import type { RedisPort } from '@archinest/redis';
import type { ScenarioContext } from '../scenario_context.js';
import { eventually } from '../test_helpers.js';
import { clusterConfig, redisOf, setResult, splitList } from './redis_adapter_steps.js';

When(
  'I arset index {int} to {string} in array {string} in {word}',
  async function (this: ScenarioContext, index: number, values: string, name: string, _kind: string) {
    await redisOf(this).arrays.arset(name, index, ...splitList(values));
  },
);

When(
  'I arring size {int} with {string} into array {string} in {word}',
  async function (this: ScenarioContext, size: number, values: string, name: string, _kind: string) {
    await redisOf(this).arrays.arring(name, size, ...splitList(values));
  },
);

When(
  'I get array index {int} from {string} in {word}',
  async function (this: ScenarioContext, index: number, name: string, _kind: string) {
    this.store('array-value', (await redisOf(this).arrays.arget(name, index)) ?? 'None');
  },
);

When(
  'I delete array index {int} from {string} in {word}',
  async function (this: ScenarioContext, index: number, name: string, _kind: string) {
    await redisOf(this).arrays.ardel(name, index);
  },
);

Then('the array {string} should have {int} elements', async function (this: ScenarioContext, name: string, count: number) {
  assert.equal(await redisOf(this).arrays.arlen(name), count);
});

Then('the array value should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.require('array-value'), expected);
});

async function indexed(redis: RedisPort, name: string): Promise<true | undefined> {
  const info = await redis.searchIndex(name).info();
  return Number(info['num_docs']) === 1 && Number(info['indexing']) === 0 ? true : undefined;
}

When('I run a hybrid Redis search with score explanations', async function (this: ScenarioContext) {
  const redis = redisOf(this);
  const name = 'bdd-hybrid-explain';
  const handle = redis.searchIndex(name);
  const schema = IndexSchemaDto.validate({
    fields: [
      { fieldType: 'text', name: 'title' },
      { fieldType: 'vector', name: 'vector', dim: 2 },
    ],
  });
  assert.equal(await handle.createIndex(schema, `${name}:`), true);
  this.onCleanup(async () => {
    await handle.dropIndex(true);
  });
  assert.equal(await handle.upsertHash(`${name}:doc`, { title: 'Redis database' }, 'vector', [1, 0]), true);
  await eventually(() => indexed(redis, name), { timeoutMs: 3000 });
  const query = HybridQueryDto.validate({ search: { query: 'redis' }, vsim: { field: 'vector', k: 1 }, explainScore: true });
  setResult(this, await handle.hybridSearch(query, { vector: Buffer.from(new Float32Array([1, 0]).buffer) }));
});

Then('the hybrid hit includes a numeric score and its explanation', function (this: ScenarioContext) {
  const result = this.require<HybridResult>('result');
  assert.equal(result.totalResults, 1);
  const [score, explanation] = result.results[0]!['score'] as [number, unknown];
  assert.equal(typeof score, 'number');
  assert.ok(!Number.isNaN(score));
  assert.ok(explanation);
});

async function settled(redis: RedisPort): Promise<Record<string, unknown>> {
  return eventually(
    async () => {
      const status = await redis.backupStatus();
      return ['pending', 'snapshotting'].includes(String(status['state'])) ? undefined : status;
    },
    { timeoutMs: 3000 },
  );
}

When('I start, seal, abort and clean up Redis backups', async function (this: ScenarioContext) {
  const redis = redisOf(this);
  await redis.strings.set('bdd-backup', 'backed up');
  assert.equal(await redis.backupStart(), 'OK');
  await settled(redis);
  assert.equal(await redis.backupSeal(), 'OK');
  const sealed = await redis.backupStatus();
  const artifacts = await redis.backupList();
  assert.equal(await redis.backupCleanup(), 'OK');
  assert.equal(await redis.backupStart(), 'OK');
  assert.equal(await redis.backupAbort(), 'OK');
  const aborted = await redis.backupStatus();
  assert.equal(await redis.backupCleanup(), 'OK');
  this.store('backups', [sealed['state'], artifacts.length > 0, aborted['state'], aborted['error']]);
});

Then('Redis reports one sealed backup followed by an aborted backup', function (this: ScenarioContext) {
  assert.deepEqual(this.require('backups'), ['sealed', true, 'failed', 'aborted by user']);
});

When('I subscribe and publish on a Redis shard channel', async function (this: ScenarioContext) {
  const pubsub = redisOf(this).pubsub;
  const messages: string[] = [];
  const subscription = await pubsub.ssubscribe('bdd-shard', (message) => messages.push(message));
  this.onCleanup(() => subscription.unsubscribe());
  const receivers = await pubsub.spublish('bdd-shard', 'message');
  await eventually(() => Promise.resolve(messages.length > 0 ? true : undefined), { timeoutMs: 2000 });
  this.store('shard-delivery', { receivers, messages });
});

Then('the shard subscriber receives the message', function (this: ScenarioContext) {
  assert.deepEqual(this.require('shard-delivery'), { receivers: 1, messages: ['message'] });
});

Given('a configured cluster with a client side cache', async function (this: ScenarioContext) {
  const writer = new RedisAdapter(clusterConfig());
  const cached = new RedisAdapter(clusterConfig(), undefined, { clientCache: {} });
  this.onCleanup(() => writer.close());
  this.onCleanup(() => cached.close());
  await writer.flushDb();
  this.store('writer', writer);
  this.store('cached', cached);
});

type ClusterClient = Extract<RedisAdapter['client'], { nodes: unknown }>;

async function clusterGets(adapter: RedisAdapter): Promise<number> {
  const stats = await Promise.all((adapter.client as ClusterClient).nodes('master').map((node) => node.info('commandstats')));
  return stats.reduce((total, text) => total + Number(/cmdstat_get:calls=(\d+)/.exec(text)?.[1] ?? 0), 0);
}

When('I read a key repeatedly and then write it from another client', async function (this: ScenarioContext) {
  const writer = this.require<RedisAdapter>('writer');
  const cached = this.require<RedisAdapter>('cached');
  await writer.strings.set('bdd-cluster-cached', 'first');
  const before = await clusterGets(writer);
  assert.equal(await cached.strings.get('bdd-cluster-cached'), 'first');
  assert.equal(await cached.strings.get('bdd-cluster-cached'), 'first');
  const calls = (await clusterGets(writer)) - before;
  await writer.strings.set('bdd-cluster-cached', 'second');
  const latest = await eventually(async () => {
    const value = await cached.strings.get('bdd-cluster-cached');
    return value === 'second' ? value : undefined;
  });
  this.store('cluster-readings', [calls, latest]);
});

Then('the second read is served from the cache and the write is seen', function (this: ScenarioContext) {
  assert.deepEqual(this.require('cluster-readings'), [1, 'second']);
});
