import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { RedisConfigSection, RedisMode } from '@archinest/core';
import { RedisAdapter, keySlot } from '@archinest/redis';
import type { RedisHealthResult } from '@archinest/redis';
import { adapterOf, attempt, containerConfig, redisOf, resultOf, setResult, splitList, unreachableAdapter } from '../support/redis-context.js';
import { eventually, sleep } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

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
    config.RETRY_ATTEMPTS = retries;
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
    config.SENTINEL_SERVICE_NAME = 'mymaster';
    config.SENTINEL_NODES = [node];
  } else {
    config.MODE = RedisMode.Cluster;
    config.CLUSTER_NODES = [node];
  }
  this.store('config-issues', config.validate());
});

When('I create a Redis config with a client certificate but no key', function (this: ScenarioContext) {
  const config = new RedisConfigSection();
  config.SSL = true;
  config.SSL_CERTFILE = 'client.crt';
  this.store('config-issues', config.validate());
});

When('I create a Redis config with a CA bundle while TLS is disabled', function (this: ScenarioContext) {
  const config = new RedisConfigSection();
  config.SSL_CA_CERTS = 'ca.crt';
  this.store('config-issues', config.validate());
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
