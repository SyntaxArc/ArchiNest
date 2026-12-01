import 'reflect-metadata';
import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import { Test } from '@nestjs/testing';
import type { INestApplicationContext } from '@nestjs/common';
import { RedisMode } from '@archinest/core';
import {
  CacheService,
  ClusterPort,
  DistributedLock,
  KeysPort,
  RateLimiter,
  RedisMock,
  RedisModule,
  RedisPort,
  StringsPort,
  perMinute,
} from '@archinest/redis';
import type { RedisHealthResult } from '@archinest/redis';
import { connectAdapter, mockOf, redisOf, resultOf, setResult } from '../support/redis-context.js';
import type { ScenarioContext } from '../support/world.js';

Given('a configured mock in cluster mode', async function (this: ScenarioContext) {
  await connectAdapter(this, 'mock', (config) => {
    config.MODE = RedisMode.Cluster;
    config.CLUSTER_NODES = ['localhost:7000'];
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
