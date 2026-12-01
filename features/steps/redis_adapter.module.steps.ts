import 'reflect-metadata';
import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { Test } from '@nestjs/testing';
import type { INestApplicationContext } from '@nestjs/common';
import {
  CacheService,
  ClusterPort,
  DistributedLock,
  HashesPort,
  KeysPort,
  ListsPort,
  PubsubPort,
  RateLimiter,
  RedisAdapter,
  RedisModule,
  RedisPort,
  SetsPort,
  SortedSetsPort,
  StringsPort,
} from '@archinest/redis';
import { containerConfig, resultOf, setResult } from '../support/redis-context.js';
import { eventually } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

Given('a Nest application importing RedisModule for the container', async function (this: ScenarioContext) {
  const module = await Test.createTestingModule({
    imports: [RedisModule.forRoot({ config: containerConfig() })],
  }).compile();
  const app = await module.init();
  this.store('app', app);
  this.onCleanup(() => app.close());
});

Then(
  'the application should provide the Redis port, every resource port and the cache, lock and rate limit services',
  function (this: ScenarioContext) {
    const app = this.require<INestApplicationContext>('app');
    assert.ok(app.get(RedisPort) instanceof RedisAdapter);
    const ports = [KeysPort, StringsPort, HashesPort, ListsPort, SetsPort, SortedSetsPort, PubsubPort, ClusterPort];
    for (const port of ports) assert.ok(app.get(port), `${port.name} is not provided`);
    assert.ok(app.get(CacheService) instanceof CacheService);
    assert.ok(app.get(DistributedLock) instanceof DistributedLock);
    assert.ok(app.get(RateLimiter) instanceof RateLimiter);
  },
);

When('the application stores and reads a key through the injected keys and strings ports', async function (this: ScenarioContext) {
  const app = this.require<INestApplicationContext>('app');
  await app.get(StringsPort).set('bdd-module-key', 'wired');
  assert.equal(await app.get(KeysPort).exists('bdd-module-key'), 1);
  setResult(this, await app.get(RedisPort).strings.get('bdd-module-key'));
  await app.get(KeysPort).delete('bdd-module-key');
});

Then('the injected ports should see the same value', function (this: ScenarioContext) {
  assert.equal(resultOf<string>(this), 'wired');
});

When('the application is closed', async function (this: ScenarioContext) {
  await this.require<INestApplicationContext>('app').close();
});

Then('the adapter connection should be closed', async function (this: ScenarioContext) {
  const { client } = this.require<INestApplicationContext>('app').get(RedisAdapter);
  await eventually(() => (client.status === 'end' ? true : undefined), { description: 'the client to end' });
});
