import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { RedisAdapter } from '@archinest/redis';
import type { ClusterNodeInfo } from '@archinest/redis';
import { adapterOf, containerConfig, redisOf } from '../redis_context.js';
import type { ScenarioContext } from '../scenario_context.js';

When('I query cluster info from the adapter', async function (this: ScenarioContext) {
  this.store('cluster-info', await redisOf(this).cluster.clusterInfo());
});

Then('cluster state should be ok', function (this: ScenarioContext) {
  assert.equal(this.require<Record<string, string>>('cluster-info')['cluster_state'], 'ok');
});

When('I query cluster nodes from the adapter', async function (this: ScenarioContext) {
  this.store('cluster-nodes', await redisOf(this).cluster.clusterNodes());
});

Then('cluster should have {int} masters and {int} replicas', function (this: ScenarioContext, masters: number, replicas: number) {
  const nodes = this.require<ClusterNodeInfo[]>('cluster-nodes');
  assert.equal(nodes.filter((node) => node.flags.includes('master')).length, masters);
  assert.equal(nodes.filter((node) => node.flags.includes('slave')).length, replicas);
});

When('I get the cluster slot for key {string}', async function (this: ScenarioContext, key: string) {
  this.store('cluster-slot', await redisOf(this).cluster.clusterKeySlot(key));
});

Then('the cluster slot should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(this.require<number>('cluster-slot'), expected);
});

Then('the slot should be between {int} and {int}', function (this: ScenarioContext, low: number, high: number) {
  const slot = this.require<number>('cluster-slot');
  assert.ok(slot >= low && slot <= high, `slot ${slot}`);
});

When('I get the cluster slots for keys {string} and {string}', async function (this: ScenarioContext, first: string, second: string) {
  const { cluster } = redisOf(this);
  this.store('cluster-slots', [await cluster.clusterKeySlot(first), await cluster.clusterKeySlot(second)]);
});

Then('both keys should share the same slot', function (this: ScenarioContext) {
  const [first, second] = this.require<number[]>('cluster-slots');
  assert.equal(first, second);
});

When('I inspect keys in the cluster slot for key {string}', async function (this: ScenarioContext, key: string) {
  const { cluster } = redisOf(this);
  const slot = await cluster.clusterKeySlot(key);
  assert.notEqual(slot, null);
  this.store('cluster-slot-count', await cluster.clusterCountKeysInSlot(slot as number));
  this.store('cluster-slot-keys', await cluster.clusterGetKeysInSlot(slot as number, 100));
});

Then('the cluster slot should contain at least {int} key', function (this: ScenarioContext, minimum: number) {
  assert.ok(this.require<number>('cluster-slot-count') >= minimum);
});

Then('the cluster slot should include key {string}', function (this: ScenarioContext, key: string) {
  assert.ok(this.require<string[]>('cluster-slot-keys').includes(key));
});

When('I read and delete keys spanning two Redis shards', async function (this: ScenarioContext) {
  const redis = redisOf(this);
  const ranges = (await redis.cluster.clusterSlots()) ?? [];
  const ownerOf = async (key: string): Promise<string> => {
    const slot = (await redis.cluster.clusterKeySlot(key)) as number;
    const range = ranges.find((candidate) => slot >= candidate.start && slot <= candidate.end);
    const node = range?.nodes[0];
    return `${node?.host}:${node?.port}`;
  };
  const keys: Record<string, string> = {};
  const owners = new Set<string>();
  for (let index = 0; owners.size < 2 || Object.keys(keys).length < 6; index += 1) {
    const key = `bdd-shard-${index}`;
    keys[key] = `value-${index}`;
    owners.add(await ownerOf(key));
  }
  await redis.strings.mset(keys);
  const names = Object.keys(keys);
  this.store('shard-owners', owners);
  this.store('shard-read', await redis.strings.mget(...names));
  this.store('shard-expected', Object.values(keys));
  this.store('shard-deleted', await redis.keys.delete(...names));
  this.store('shard-remaining', await redis.keys.exists(...names));
});

Then('both shards contribute to the Redis command replies', function (this: ScenarioContext) {
  assert.ok(this.require<Set<string>>('shard-owners').size >= 2);
  const expected = this.require<string[]>('shard-expected');
  assert.deepEqual(this.require<string[]>('shard-read'), expected);
  assert.equal(this.require<number>('shard-deleted'), expected.length);
  assert.equal(this.require<number>('shard-remaining'), 0);
});

When('I replace the connection of the adapter by closing every client on the server', async function (this: ScenarioContext) {
  const adapter = adapterOf(this);
  await adapter.strings.set('bdd-reconnect', 'kept');
  const other = new RedisAdapter(containerConfig());
  try {
    await other.connect();
    await other.client.call('CLIENT', 'KILL', 'TYPE', 'normal', 'SKIPME', 'yes');
  } finally {
    await other.close();
  }
});

Then('the adapter reconnects and reads the stored value', async function (this: ScenarioContext) {
  assert.equal(await adapterOf(this).strings.get('bdd-reconnect'), 'kept');
});
