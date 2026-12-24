import 'reflect-metadata';
import assert from 'node:assert/strict';
import { lookup } from 'node:dns/promises';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RedisConfigSection, RedisMode } from '@archinest/core';
import {
  CacheService,
  ClusterPort,
  DistributedLock,
  HashesPort,
  KeysPort,
  ListsPort,
  PubsubPort,
  RateLimit,
  RateLimitInterceptor,
  RateLimiter,
  RedisAdapter,
  RedisModule,
  RedisPort,
  SetsPort,
  SkipRateLimit,
  SortedSetsPort,
  StringsPort,
  WithLock,
  perDay,
  perHour,
  perMinute,
  perSecond,
  rateLimitWindow,
} from '@archinest/redis';
import type {
  ClusterNodeInfo,
  LockHandle,
  RateLimitInterceptorOptions,
  RateLimitResult,
  RateLimitWindow,
  RateLimitWindowInput,
} from '@archinest/redis';
import { Given, Then, When } from '@cucumber/cucumber';
import { Controller, Get, Injectable } from '@nestjs/common';
import type { INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { ScenarioContext } from '../scenario_context.js';
import { eventually, sleep } from '../test_helpers.js';
import {
  adapterOf,
  attempt,
  bootRedisApp,
  containerConfig,
  redisOf,
  resultOf,
  setResult,
  splitList,
  unreachableAdapter,
} from './redis_adapter_steps.js';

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

interface ClientOptions {
  tls?: { ca?: Buffer; rejectUnauthorized?: boolean };
  sentinelTLS?: { ca?: Buffer; rejectUnauthorized?: boolean };
  username?: string;
  sentinelUsername?: string;
  connectionName?: string;
  maxRetriesPerRequest?: number | null;
  db?: number;
}

function modeConfig(mode: string): RedisConfigSection {
  const config = new RedisConfigSection();
  if (mode === 'sentinel') {
    config.MODE = RedisMode.Sentinel;
    config.SENTINEL.SERVICE_NAME = 'mymaster';
    config.SENTINEL.NODES = ['sentinel-host:26379'];
  }
  return config;
}

function optionsOf(world: ScenarioContext): ClientOptions {
  return (world.require<RedisAdapter>('built').client as unknown as { options: ClientOptions }).options;
}

Given(
  'a Redis config in {word} mode with TLS and the username {string}',
  function (this: ScenarioContext, mode: string, username: string) {
    const directory = mkdtempSync(join(tmpdir(), 'archinest-redis-tls-'));
    const authority = join(directory, 'ca.pem');
    writeFileSync(authority, 'test-ca-bundle');
    const config = modeConfig(mode);
    config.TLS.IS_ENABLED = true;
    config.TLS.CA_CERTS = authority;
    config.TLS.CHECK_HOSTNAME = true;
    config.USERNAME = username;
    this.store('built-config', config);
    this.store('built-mode', mode);
  },
);

Given(
  'a Redis config in {word} mode with {int} retries, the client name {string} and the sentinel username {string}',
  function (this: ScenarioContext, mode: string, retries: number, name: string, sentinelUsername: string) {
    const config = modeConfig(mode);
    config.RETRY.ATTEMPTS = retries;
    config.CLIENT_NAME = name;
    config.SENTINEL.USERNAME = sentinelUsername;
    this.store('built-config', config);
    this.store('built-mode', mode);
  },
);

Given('a Redis config in {word} mode with database {int}', function (this: ScenarioContext, mode: string, database: number) {
  const config = modeConfig(mode);
  config.DATABASE = database;
  this.store('built-config', config);
  this.store('built-mode', mode);
});

Given('a Redis config in standalone mode with default resilience settings', function (this: ScenarioContext) {
  this.store('built-config', new RedisConfigSection());
  this.store('built-mode', 'standalone');
});

When('I build the Redis adapter from that config', function (this: ScenarioContext) {
  const adapter = new RedisAdapter(this.require<RedisConfigSection>('built-config'));
  this.store('built', adapter);
  this.onCleanup(() => adapter.close());
});

Then('the client connection should use TLS with the CA bundle and hostname checking enabled', function (this: ScenarioContext) {
  const options = optionsOf(this);
  const tls = this.require<string>('built-mode') === 'sentinel' ? options.sentinelTLS : options.tls;
  assert.equal(tls?.ca?.toString(), 'test-ca-bundle');
  assert.equal(tls?.rejectUnauthorized, true);
});

Then('the client connection should use the username {string}', function (this: ScenarioContext, username: string) {
  assert.equal(optionsOf(this).username, username);
});

Then(
  'the client connection should retry {int} times and carry the client name {string}',
  function (this: ScenarioContext, retries: number, name: string) {
    const options = optionsOf(this);
    assert.equal(options.maxRetriesPerRequest, retries);
    assert.equal(options.connectionName, name);
  },
);

Then('the sentinel connection should use the username {string} when the mode is sentinel', function (this: ScenarioContext, username: string) {
  if (this.require<string>('built-mode') === 'sentinel') assert.equal(optionsOf(this).sentinelUsername, username);
});

Then('the client connection should use database {int}', function (this: ScenarioContext, database: number) {
  assert.equal(optionsOf(this).db, database);
});

Then('the client connection should not carry a client name or a retry limit', function (this: ScenarioContext) {
  const options = optionsOf(this);
  assert.ok(!options.connectionName);
  assert.notEqual(options.maxRetriesPerRequest, 3);
  assert.ok(!options.tls);
});

When(
  'I create the ACL user {string} with password {string} and connect as that user',
  async function (this: ScenarioContext, user: string, password: string) {
    const admin = new RedisAdapter(containerConfig());
    await admin.connect();
    await admin.client.call('ACL', 'SETUSER', user, 'on', `>${password}`, '~*', '&*', '+@all');
    const config = containerConfig();
    config.USERNAME = user;
    config.PASSWORD = password;
    const adapter = new RedisAdapter(config);
    await adapter.connect();
    this.store('acl-adapter', adapter);
    this.onCleanup(async () => {
      await adapter.close();
      await admin.client.call('ACL', 'DELUSER', user);
      await admin.close();
    });
  },
);

Then('the connected Redis user should be {string}', async function (this: ScenarioContext, user: string) {
  assert.equal(await this.require<RedisAdapter>('acl-adapter').client.call('ACL', 'WHOAMI'), user);
});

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

function limiterOf(world: ScenarioContext): RateLimiter {
  return world.require<RateLimiter>('limiter');
}

function lastResult(world: ScenarioContext): RateLimitResult {
  return resultOf<RateLimitResult>(world);
}

async function consume(
  world: ScenarioContext,
  identifier: string,
  windows: RateLimitWindow | RateLimitWindow[],
  options: { scope?: string; cost?: number } = {},
  times = 1,
): Promise<void> {
  const results: RateLimitResult[] = [];
  await attempt(world, async () => {
    for (let index = 0; index < times; index += 1) results.push(await limiterOf(world).consume(identifier, windows, options));
    return results.at(-1);
  });
  world.store('results', results);
}

Given('a rate limiter service', async function (this: ScenarioContext) {
  const app = await bootRedisApp(this);
  this.store('limiter', app.get(RateLimiter));
});

Given('a rate limiter over an unreachable Redis server that fails {word}', function (this: ScenarioContext, mode: string) {
  this.store('limiter', new RateLimiter(unreachableAdapter(this), { failClosed: mode === 'closed' }));
});

Then(
  'the window of {int} calls with {string} should last {int} milliseconds',
  function (this: ScenarioContext, calls: number, components: string, milliseconds: number) {
    const tokens = components.split(' ');
    const input: Record<string, number> = { calls };
    for (let index = 0; index < tokens.length; index += 2) input[tokens[index] as string] = Number(tokens[index + 1]);
    const window = rateLimitWindow(input as RateLimitWindowInput);
    assert.deepEqual(window, { limit: calls, windowMs: milliseconds });
  },
);

Then(
  'the shorthand windows for {int} calls should last {int}, {int}, {int} and {int} milliseconds',
  function (this: ScenarioContext, calls: number, second: number, minute: number, hour: number, day: number) {
    const windows = [perSecond(calls), perMinute(calls), perHour(calls), perDay(calls)];
    assert.deepEqual(windows.map((window) => window.windowMs), [second, minute, hour, day]);
    assert.ok(windows.every((window) => window.limit === calls));
  },
);

When(/^I build a rate limit window with (.+)$/, async function (this: ScenarioContext, kind: string) {
  const inputs: Record<string, RateLimitWindowInput> = {
    'zero calls': { calls: 0, seconds: 1 },
    'a fractional count': { calls: 1.5, seconds: 1 },
    'a negative duration': { calls: 1, seconds: -1 },
    'no duration at all': { calls: 1 },
  };
  const input = inputs[kind];
  assert.ok(input, `unknown window input ${kind}`);
  await attempt(this, async () => rateLimitWindow(input));
});

When(
  '{string} consumes a window of {int} calls per minute {int} times',
  async function (this: ScenarioContext, identifier: string, calls: number, times: number) {
    await consume(this, identifier, perMinute(calls), {}, times);
  },
);

When('{string} consumes a window of {int} calls per minute', async function (this: ScenarioContext, identifier: string, calls: number) {
  await consume(this, identifier, perMinute(calls));
});

When(
  '{string} consumes a window of {int} calls per minute in the scope {string}',
  async function (this: ScenarioContext, identifier: string, calls: number, scope: string) {
    await consume(this, identifier, perMinute(calls), { scope });
  },
);

When(
  '{string} consumes a window of {int} calls per minute with a cost of {int}',
  async function (this: ScenarioContext, identifier: string, calls: number, cost: number) {
    await consume(this, identifier, perMinute(calls), { cost });
  },
);

When(
  '{string} consumes a window of {int} calls per {int} milliseconds',
  async function (this: ScenarioContext, identifier: string, calls: number, milliseconds: number) {
    await consume(this, identifier, rateLimitWindow({ calls, milliseconds }));
  },
);

When(
  '{string} consumes the windows {int} calls per second and {int} calls per minute',
  async function (this: ScenarioContext, identifier: string, perSec: number, perMin: number) {
    await consume(this, identifier, [perSecond(perSec), perMinute(perMin)]);
  },
);

When('{string} consumes no windows', async function (this: ScenarioContext, identifier: string) {
  await consume(this, identifier, []);
});

Then('every consumption should be allowed', function (this: ScenarioContext) {
  assert.ok(this.require<RateLimitResult[]>('results').every((result) => result.allowed));
});

Then('the last consumption should report {int} remaining', function (this: ScenarioContext, remaining: number) {
  assert.equal(lastResult(this).remaining, remaining);
});

Then('the consumption should be rejected', function (this: ScenarioContext) {
  assert.equal(lastResult(this).allowed, false);
});

Then('the consumption should be allowed', function (this: ScenarioContext) {
  assert.equal(lastResult(this).allowed, true);
});

Then('the consumption should be allowed with {int} remaining', function (this: ScenarioContext, remaining: number) {
  assert.equal(lastResult(this).allowed, true);
  assert.equal(lastResult(this).remaining, remaining);
});

Then('the rejection should advise a retry within {int} seconds', function (this: ScenarioContext, seconds: number) {
  const { retryAfterSeconds } = lastResult(this);
  assert.ok(retryAfterSeconds >= 1 && retryAfterSeconds <= seconds, `retry after ${retryAfterSeconds}`);
});

Then('the rejection should come from the window of {int} calls', function (this: ScenarioContext, limit: number) {
  assert.equal(lastResult(this).limit, limit);
});

Then(
  'the peeked count for {string} in a window of {int} calls per minute should be {int}',
  async function (this: ScenarioContext, identifier: string, calls: number, expected: number) {
    assert.equal(await limiterOf(this).peek(identifier, perMinute(calls)), expected);
  },
);

When('I reset {string} for a window of {int} calls per minute', async function (this: ScenarioContext, identifier: string, calls: number) {
  await limiterOf(this).reset(identifier, perMinute(calls));
  assert.equal(await redisOf(this).keys.exists(limiterOf(this).keyFor(identifier, perMinute(calls))), 0);
});

Then('the rate limit key for {string} should be {string}', function (this: ScenarioContext, identifier: string, expected: string) {
  assert.equal(limiterOf(this).keyFor(identifier, perMinute(5)), expected);
});

Then('the rate limit outcome should be {string}', function (this: ScenarioContext, expected: string) {
  const error = this.get<Error>('error');
  const outcome = error === undefined ? (lastResult(this).allowed ? 'allowed' : 'rejected') : error.constructor.name.startsWith('Cache') ? 'CacheError' : error.name;
  assert.equal(outcome, expected);
});

@Controller('things')
@RateLimit(perMinute(3))
class ThingsController {
  @Get('open')
  open(): { ok: true } {
    return { ok: true };
  }

  @Get('strict')
  @RateLimit(perMinute(1), { scope: 'strict' })
  strict(): { ok: true } {
    return { ok: true };
  }

  @Get('free')
  @SkipRateLimit()
  free(): { ok: true } {
    return { ok: true };
  }

  @Get('keyed')
  @RateLimit(perMinute(1), { identify: (request) => String(request.headers['x-api-key']) })
  keyed(): { ok: true } {
    return { ok: true };
  }

  @Get('costly')
  @RateLimit(perMinute(5), { cost: 3 })
  costly(): { ok: true } {
    return { ok: true };
  }

  @Get('stacked')
  @RateLimit([perSecond(100), perMinute(2)])
  stacked(): { ok: true } {
    return { ok: true };
  }
}

@Controller('plain')
class PlainController {
  @Get()
  plain(): { ok: true } {
    return { ok: true };
  }

  @Get('health')
  health(): { ok: true } {
    return { ok: true };
  }
}

async function localProxies(): Promise<string[]> {
  const resolved = await lookup('localhost', { all: true });
  const addresses = resolved.map((entry) => entry.address);
  return [...addresses, ...addresses.map((address) => `::ffff:${address}`)];
}

async function boot(world: ScenarioContext, rateLimit: RateLimitInterceptorOptions, plainOnly: boolean): Promise<void> {
  const app = await bootRedisApp(world, {
    http: true,
    redis: { rateLimit },
    controllers: plainOnly ? [PlainController] : [ThingsController, PlainController],
    configure: (instance) => instance.useGlobalInterceptors(instance.get(RateLimitInterceptor)),
  });
  world.store('base', await app.getUrl());
}

async function request(world: ScenarioContext, path: string, headers: Record<string, string> = {}): Promise<Response> {
  const response = await fetch(`${world.require<string>('base')}${path}`, { headers });
  world.store('response', response);
  return response;
}

function statuses(text: string): number[] {
  return text.split(',').map((status) => Number(status.trim()));
}

async function sequence(world: ScenarioContext, path: string, count: number): Promise<number[]> {
  const seen: number[] = [];
  for (let index = 0; index < count; index += 1) seen.push((await request(world, path)).status);
  return seen;
}

Given('an HTTP application with rate limited routes', async function (this: ScenarioContext) {
  await boot(this, { trustedProxies: await localProxies() }, false);
});

Given(
  'an HTTP application with the default window {int} calls per minute, the skipped path {string} and no headers',
  async function (this: ScenarioContext, calls: number, skipped: string) {
    await boot(this, { defaultWindows: [perMinute(calls)], skipPaths: [skipped], headers: false }, true);
  },
);

When('I request {string} {int} times', async function (this: ScenarioContext, path: string, count: number) {
  await sequence(this, path, count);
});

Then(
  'the last response should be {int} with the rate limit headers limit {int} and remaining {int}',
  function (this: ScenarioContext, status: number, limit: number, remaining: number) {
    const response = this.require<Response>('response');
    assert.equal(response.status, status);
    assert.equal(response.headers.get('x-ratelimit-limit'), String(limit));
    assert.equal(response.headers.get('x-ratelimit-remaining'), String(remaining));
    assert.ok(Number(response.headers.get('x-ratelimit-reset')) > 0);
    assert.equal(response.headers.get('retry-after'), null);
  },
);

Then(
  'the last response should be {int} with the code {string} and a Retry-After header',
  async function (this: ScenarioContext, status: number, code: string) {
    const response = this.require<Response>('response');
    assert.equal(response.status, status);
    assert.equal(response.headers.get('retry-after'), '60');
    assert.equal(response.headers.get('x-ratelimit-remaining'), '0');
    const body = (await response.json()) as { code: string; details: { limit: number } };
    assert.equal(body.code, code);
    assert.equal(body.details.limit, 3);
  },
);

Then('requesting {string} {int} times should answer {string}', async function (this: ScenarioContext, path: string, count: number, expected: string) {
  assert.deepEqual(await sequence(this, path, count), statuses(expected));
});

Then(
  'requesting {string} {int} times should answer {string} without rate limit headers',
  async function (this: ScenarioContext, path: string, count: number, expected: string) {
    assert.deepEqual(await sequence(this, path, count), statuses(expected));
    assert.equal(this.require<Response>('response').headers.get('x-ratelimit-limit'), null);
  },
);

Then('requesting {string} {int} times should always answer {int}', async function (this: ScenarioContext, path: string, count: number, status: number) {
  assert.deepEqual(await sequence(this, path, count), Array.from({ length: count }, () => status));
});

Then('requesting {string} with the keys {string} should answer {string}', async function (this: ScenarioContext, path: string, keys: string, expected: string) {
  const seen: number[] = [];
  for (const key of keys.split(',')) seen.push((await request(this, path, { 'x-api-key': key })).status);
  assert.deepEqual(seen, statuses(expected));
});

Then(
  'requesting {string} with the forwarded addresses {string} should count them separately',
  async function (this: ScenarioContext, path: string, addresses: string) {
    const [first = '', second = ''] = addresses.split(',');
    const from = async (address: string): Promise<number> => (await request(this, path, { 'x-forwarded-for': address })).status;
    assert.deepEqual([await from(first), await from(first), await from(first)], [200, 200, 200]);
    assert.equal(await from(second), 200);
    assert.equal(await from(first), 429);
  },
);

Then('the last response should carry no rate limit headers', function (this: ScenarioContext) {
  const { headers } = this.require<Response>('response');
  assert.equal(headers.get('x-ratelimit-limit'), null);
  assert.equal(headers.get('x-ratelimit-remaining'), null);
});

async function serverGets(writer: RedisAdapter): Promise<number> {
  const stats = await writer.client.info('commandstats');
  return Number(/cmdstat_get:calls=(\d+)/.exec(stats)?.[1] ?? 0);
}

When('I cache selected Redis reads with both tracking modes', async function (this: ScenarioContext) {
  const config = containerConfig();
  const writer = new RedisAdapter(config);
  this.onCleanup(() => writer.close());
  const readings: [number, string][] = [];
  for (const trackingMode of ['OPTIN', 'OPTOUT'] as const) {
    const [cachedKey, otherKey] = [`cached-${trackingMode}`, `uncached-${trackingMode}`];
    const cached = new RedisAdapter(config, undefined, {
      clientCache: { trackingMode, cachePredicate: (command, keys) => command === 'GET' && keys[0] === cachedKey },
    });
    this.onCleanup(() => cached.close());
    await writer.strings.mset({ [cachedKey]: 'first', [otherKey]: 'other' });
    const before = await serverGets(writer);
    for (const [key, value] of [[cachedKey, 'first'], [otherKey, 'other']] as const) {
      assert.equal(await cached.strings.get(key), value);
      assert.equal(await cached.strings.get(key), value);
    }
    const calls = (await serverGets(writer)) - before;
    await writer.strings.set(cachedKey, 'second');
    const latest = await eventually(async () => {
      const value = await cached.strings.get(cachedKey);
      return value === 'second' ? value : undefined;
    });
    readings.push([calls, latest]);
  }
  this.store('cache-readings', readings);
});

Then('tracking invalidates cached values and ineligible reads still reach Redis', function (this: ScenarioContext) {
  assert.deepEqual(this.require('cache-readings'), [[3, 'second'], [3, 'second']]);
});

When(
  'I iterate keys matching {string} and members of the set {string} directly in {word}',
  async function (this: ScenarioContext, pattern: string, setName: string, _kind: string) {
    const keys: string[] = [];
    for await (const key of redisOf(this).keys.scanIter({ match: pattern })) keys.push(key);
    const members: string[] = [];
    for await (const member of redisOf(this).sets.sscanIter(setName)) members.push(member);
    this.store('iterated', { keys: keys.sort(), members: members.sort() });
  },
);

Then(
  'the directly iterated keys should be {string} and members {string}',
  function (this: ScenarioContext, keys: string, members: string) {
    assert.deepEqual(this.require('iterated'), { keys: splitList(keys), members: splitList(members) });
  },
);

When(
  'I scan the fields of hash {string} and the members of sorted set {string} in {word}',
  async function (this: ScenarioContext, hash: string, sortedSet: string, _kind: string) {
    await redisOf(this).hashes.hset(hash, { name: 'ada', role: 'admin' });
    await redisOf(this).sortedSets.zadd(sortedSet, { low: 1, high: 2 });
    const fields: [string, string][] = [];
    for await (const entry of redisOf(this).hashes.hscanIter(hash, { match: 'n*' })) fields.push(entry);
    const members: [string, number][] = [];
    for await (const { member, score } of redisOf(this).sortedSets.zscanIter(sortedSet)) members.push([member, score]);
    this.store('scanned', { fields, members: members.sort((left, right) => left[1] - right[1]) });
  },
);

Then('the scans should yield the matching field and every scored member', function (this: ScenarioContext) {
  assert.deepEqual(this.require('scanned'), {
    fields: [['name', 'ada']],
    members: [['low', 1], ['high', 2]],
  });
});
