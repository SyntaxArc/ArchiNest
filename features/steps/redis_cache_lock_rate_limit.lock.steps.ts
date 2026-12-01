import assert from 'node:assert/strict';
import { Injectable } from '@nestjs/common';
import { Given, Then, When } from '@cucumber/cucumber';
import { DistributedLock, WithLock } from '@archinest/redis';
import type { LockHandle } from '@archinest/redis';
import { bootRedisApp } from '../support/redis-nest.js';
import { attempt, redisOf, resultOf, setResult } from '../support/redis-context.js';
import { sleep } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

@Injectable()
class Workers {
  active = 0;
  maxActive = 0;

  @WithLock<[number]>({ key: (id) => `work:${id}`, waitMs: 3000, ttlMs: 5000 })
  async run(_id: number): Promise<void> {
    this.active += 1;
    this.maxActive = Math.max(this.maxActive, this.active);
    await sleep(80);
    this.active -= 1;
  }

  @WithLock<[number, number]>({ key: (id) => `short:${id}`, waitMs: 50, ttlMs: 5000 })
  async hold(_id: number, milliseconds: number): Promise<void> {
    await sleep(milliseconds);
  }
}

function lockOf(world: ScenarioContext): DistributedLock {
  return world.require<DistributedLock>('lock');
}

function handleOf(world: ScenarioContext): LockHandle {
  return world.require<LockHandle>('handle');
}

function otherOf(world: ScenarioContext): LockHandle | null {
  return world.require<LockHandle | null>('other');
}

Given('a distributed lock service', async function (this: ScenarioContext) {
  const app = await bootRedisApp(this);
  this.store('lock', app.get(DistributedLock));
});

When('I acquire the lock {string}', async function (this: ScenarioContext, name: string) {
  this.store('handle', await lockOf(this).acquire(name));
});

When(
  'I acquire the lock {string} with a TTL of {int} milliseconds',
  async function (this: ScenarioContext, name: string, ttlMs: number) {
    this.store('handle', await lockOf(this).acquire(name, { ttlMs }));
  },
);

Then('the lock should be held', async function (this: ScenarioContext) {
  assert.equal(await handleOf(this).isHeld(), true);
});

Then('the lock should not be held', async function (this: ScenarioContext) {
  assert.equal(await handleOf(this).isHeld(), false);
});

When('I release the lock', async function (this: ScenarioContext) {
  setResult(this, await handleOf(this).release());
});

Then('releasing the lock again should report false', async function (this: ScenarioContext) {
  assert.equal(await handleOf(this).release(), false);
});

When('another holder tries the lock {string} without waiting', async function (this: ScenarioContext, name: string) {
  this.store('other', await lockOf(this).tryAcquire(name));
});

When(
  'another holder acquires the lock {string} for {int} milliseconds of waiting',
  async function (this: ScenarioContext, name: string, waitMs: number) {
    await attempt(this, () => lockOf(this).acquire(name, { waitMs }));
  },
);

When(
  'another holder waits up to {int} milliseconds for the lock {string}',
  async function (this: ScenarioContext, waitMs: number, name: string) {
    this.store('other', await lockOf(this).tryAcquire(name, { waitMs, retryDelayMs: 20 }));
  },
);

When('the lock is released after {int} milliseconds', function (this: ScenarioContext, milliseconds: number) {
  const handle = handleOf(this);
  setTimeout(() => void handle.release(), milliseconds);
});

Then('the other holder should not get the lock', function (this: ScenarioContext) {
  assert.equal(otherOf(this), null);
});

Then('the other holder should get the lock', function (this: ScenarioContext) {
  assert.notEqual(otherOf(this), null);
});

Then('the other holder should still hold the lock', async function (this: ScenarioContext) {
  assert.equal(await otherOf(this)?.isHeld(), true);
});

When('I extend the lock to {int} milliseconds', async function (this: ScenarioContext, milliseconds: number) {
  setResult(this, await handleOf(this).extend(milliseconds));
});

Then('the extension should be applied', function (this: ScenarioContext) {
  assert.equal(resultOf<boolean>(this), true);
});

Then('the extension should be refused', function (this: ScenarioContext) {
  assert.equal(resultOf<boolean>(this), false);
});

When('I run work under the lock {string} that returns {string}', async function (this: ScenarioContext, name: string, value: string) {
  await attempt(this, () => lockOf(this).withLock(name, () => value));
});

When('I run work under the lock {string} that fails with {string}', async function (this: ScenarioContext, name: string, message: string) {
  await attempt(this, () =>
    lockOf(this).withLock(name, () => {
      throw new Error(message);
    }),
  );
});

Then('the work result should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(resultOf<string>(this), expected);
});

Given('a service whose method uses WithLock keyed by its argument', async function (this: ScenarioContext) {
  const app = await bootRedisApp(this, {
    providers: [Workers],
    redis: { lock: { keyPrefix: 'custom:', retryDelayMs: 5, retryJitterMs: 5 } },
  });
  this.store('workers', app.get(Workers));
});

When('{int} calls for the key {int} run at once', async function (this: ScenarioContext, count: number, id: number) {
  const workers = this.require<Workers>('workers');
  await Promise.all(Array.from({ length: count }, () => workers.run(id)));
});

When('{int} calls for different keys run at once', async function (this: ScenarioContext, count: number) {
  const workers = this.require<Workers>('workers');
  workers.maxActive = 0;
  await Promise.all(Array.from({ length: count }, (_, index) => workers.run(100 + index)));
});

Then('the calls should have run one after another', function (this: ScenarioContext) {
  assert.equal(this.require<Workers>('workers').maxActive, 1);
});

Then('the calls should have overlapped', function (this: ScenarioContext) {
  assert.equal(this.require<Workers>('workers').maxActive, 2);
});

When(
  'a call for the key {int} holds the lock while another call waits {int} milliseconds',
  async function (this: ScenarioContext, id: number, waitMs: number) {
    const workers = this.require<Workers>('workers');
    const holder = workers.hold(id, waitMs * 6);
    await sleep(waitMs / 2);
    this.store('prefixed', (await redisOf(this).keys.exists(`custom:short:${id}`)) === 1);
    await attempt(this, () => workers.hold(id, 0));
    await holder;
  },
);

Then('the lock key prefix option should be honoured', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('prefixed'), true);
});
