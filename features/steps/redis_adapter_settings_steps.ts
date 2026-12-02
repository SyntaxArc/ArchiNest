import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Given, Then, When } from '@cucumber/cucumber';
import { RedisConfigSection, RedisMode } from '@archinest/core';
import { RedisAdapter } from '@archinest/redis';
import { containerConfig } from '../redis_context.js';
import type { ScenarioContext } from '../scenario_context.js';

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
    config.SENTINEL_SERVICE_NAME = 'mymaster';
    config.SENTINEL_NODES = ['sentinel-host:26379'];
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
    config.SSL = true;
    config.SSL_CA_CERTS = authority;
    config.SSL_CHECK_HOSTNAME = true;
    config.USERNAME = username;
    this.store('built-config', config);
    this.store('built-mode', mode);
  },
);

Given(
  'a Redis config in {word} mode with {int} retries, the client name {string} and the sentinel username {string}',
  function (this: ScenarioContext, mode: string, retries: number, name: string, sentinelUsername: string) {
    const config = modeConfig(mode);
    config.RETRY_ATTEMPTS = retries;
    config.CLIENT_NAME = name;
    config.SENTINEL_USERNAME = sentinelUsername;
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
