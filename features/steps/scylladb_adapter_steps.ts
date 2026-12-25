import assert from 'node:assert/strict';
import { Before, Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import * as core from '@archinest/core';
import { BaseError, ScyllaDBConfigSection } from '@archinest/core';
import { buildClientOptions, consistencyOf, ScyllaDBAdapter, toScyllaDBError } from '@archinest/scylladb';
import type { ScyllaDBClientOptions, ScyllaDBHealth, ScyllaDBPoolStats, ScyllaDBPreparedStatement, ScyllaDBRow } from '@archinest/scylladb';
import { Logger } from '@nestjs/common';
import cassandra from 'cassandra-driver';
import type { ScenarioContext } from '../scenario_context.js';
import { runAdapterSpans } from '../test_apm.js';
import { ContainerManager } from '../test_containers.js';

const LEAKY_ERROR = 'secret node 10.0.0.9 refused the connection';

const { errors, types } = cassandra;

function settings(overrides: Partial<ScyllaDBConfigSection> = {}): ScyllaDBConfigSection {
  return Object.assign(new ScyllaDBConfigSection(), overrides);
}

function serverSettings(overrides: Partial<ScyllaDBConfigSection> = {}): ScyllaDBConfigSection {
  const container = ContainerManager.get('scylladb');
  return settings({ CONTACT_POINTS: [container.host], PORT: container.port, ADDRESS_TRANSLATION_ENABLED: true, ...overrides });
}

async function connected(world: ScenarioContext, overrides: Partial<ScyllaDBConfigSection> = {}): Promise<ScyllaDBAdapter> {
  const adapter = await ScyllaDBAdapter.create(serverSettings(overrides));
  world.onCleanup(() => adapter.close());
  return adapter;
}

async function adapterOf(world: ScenarioContext): Promise<ScyllaDBAdapter> {
  const existing = world.get<ScyllaDBAdapter>('scylla');
  if (existing !== undefined) return existing;
  const adapter = await connected(world);
  world.store('scylla', adapter);
  return adapter;
}

async function attempt(world: ScenarioContext, work: () => Promise<unknown>): Promise<void> {
  world.store('scylla-error', undefined);
  try {
    world.store('scylla-result', await work());
  } catch (error) {
    world.store('scylla-error', error);
  }
}

async function captureWarnings(work: () => Promise<unknown>): Promise<string[]> {
  const prototype = Logger.prototype as unknown as Record<string, unknown>;
  const original = prototype['warn'];
  const messages: string[] = [];
  prototype['warn'] = (message: unknown) => {
    messages.push(String(message));
  };
  try {
    await work();
  } finally {
    prototype['warn'] = original;
  }
  return messages;
}

function value(text: string): unknown {
  if (/^-?\d+$/.test(text)) return Number(text);
  if (text === 'true' || text === 'false') return text === 'true';
  return text;
}

function rows(world: ScenarioContext): ScyllaDBRow[] {
  return world.require<ScyllaDBRow[]>('scylla-rows');
}

Before({ tags: '@needs-scylladb' }, function (this: ScenarioContext) {
  this.store('scylla-server', true);
});

Given('a ScyllaDB test container is running', function (this: ScenarioContext) {
  if (this.has('scylla-server')) assert.ok(ContainerManager.get('scylladb').port > 0);
});

Given('a ScyllaDB adapter is configured', function (this: ScenarioContext) {
  this.store('scylla-configured', true);
});

Given('a keyspace {string} with replication factor {int} exists', async function (this: ScenarioContext, keyspace: string, factor: number) {
  const adapter = await adapterOf(this);
  await adapter.createKeyspace(keyspace, factor);
  await adapter.useKeyspace(keyspace);
});

Given('a table {string} with schema {string}', async function (this: ScenarioContext, _table: string, schema: string) {
  await (await adapterOf(this)).createTable(schema);
});

Given('data exists in table {string}:', async function (this: ScenarioContext, table: string, data: DataTable) {
  const adapter = await adapterOf(this);
  for (const row of data.hashes()) {
    await adapter.insert(table, Object.fromEntries(Object.entries(row).map(([key, text]) => [key, value(String(text))])));
  }
});

When('I create a keyspace {string} with replication factor {int}', async function (this: ScenarioContext, keyspace: string, factor: number) {
  await (await adapterOf(this)).createKeyspace(keyspace, factor);
});

When('I use keyspace {string}', async function (this: ScenarioContext, keyspace: string) {
  await (await adapterOf(this)).useKeyspace(keyspace);
});

When('I drop keyspace {string}', async function (this: ScenarioContext, keyspace: string) {
  await (await adapterOf(this)).dropKeyspace(keyspace);
});

When('I create a table {string} with schema {string}', async function (this: ScenarioContext, _table: string, schema: string) {
  await (await adapterOf(this)).createTable(schema);
});

When('I drop table {string}', async function (this: ScenarioContext, table: string) {
  await (await adapterOf(this)).dropTable(table);
});

When(
  'I insert data into table {string} with id {int}, name {string}, age {int}',
  async function (this: ScenarioContext, table: string, id: number, name: string, age: number) {
    await (await adapterOf(this)).insert(table, { id, name, age });
  },
);

When(
  'I insert data into table {string} with id {int}, name {string}, price {float}',
  async function (this: ScenarioContext, table: string, id: number, name: string, price: number) {
    await (await adapterOf(this)).insert(table, { id, name, price });
  },
);

When('I select from table {string} where id equals {int}', async function (this: ScenarioContext, table: string, id: number) {
  this.store('scylla-rows', await (await adapterOf(this)).select(table, { conditions: { id } }));
});

When(
  'I update table {string} setting quantity to {int} where id equals {int}',
  async function (this: ScenarioContext, table: string, quantity: number, id: number) {
    await (await adapterOf(this)).update(table, { quantity }, { id });
  },
);

When('I delete from table {string} where id equals {int}', async function (this: ScenarioContext, table: string, id: number) {
  await (await adapterOf(this)).delete(table, { id });
});

When('I prepare statement {string}', async function (this: ScenarioContext, query: string) {
  this.store('scylla-statement', await (await adapterOf(this)).prepare(query));
});

When(
  'I execute prepared statement with id {int}, message {string}, level {string}',
  async function (this: ScenarioContext, id: number, message: string, level: string) {
    const statement = this.require<ScyllaDBPreparedStatement>('scylla-statement');
    await (await adapterOf(this)).executePrepared(statement, { id, message, level });
  },
);

When('I execute batch statements:', async function (this: ScenarioContext, data: DataTable) {
  await (await adapterOf(this)).batchExecute(data.raw().map((row) => String(row[0])));
});

Then('the keyspace {string} should be created successfully', async function (this: ScenarioContext, keyspace: string) {
  const result = await (await adapterOf(this)).execute('SELECT keyspace_name FROM system_schema.keyspaces WHERE keyspace_name = ?', [keyspace]);
  assert.equal(result.rowLength, 1);
});

Then('the keyspace context should be {string}', async function (this: ScenarioContext, keyspace: string) {
  assert.equal((await adapterOf(this)).getSession().keyspace, keyspace);
});

Then(/^the table "([^"]*)" should contain (\d+) rows?$/, async function (this: ScenarioContext, table: string, count: string) {
  assert.equal((await (await adapterOf(this)).select(table)).length, Number(count));
});

Then(/^the result should contain (\d+) rows?$/, function (this: ScenarioContext, count: string) {
  assert.equal(rows(this).length, Number(count));
});

Then('the result row should have name {string} and department {string}', function (this: ScenarioContext, name: string, department: string) {
  const row = rows(this)[0];
  assert.ok(row);
  assert.equal(row['name'], name);
  assert.equal(row['department'], department);
});

Then('the result row should have quantity {int}', function (this: ScenarioContext, quantity: number) {
  assert.equal(rows(this)[0]?.['quantity'], quantity);
});

Then('the result row should have data {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(rows(this)[0]?.['data'], expected);
});

Then('the table {string} should not exist', async function (this: ScenarioContext, table: string) {
  const adapter = await adapterOf(this);
  await assert.rejects(adapter.select(table), core.NotFoundError);
});

Then('the keyspace {string} should not exist', async function (this: ScenarioContext, keyspace: string) {
  const result = await (await adapterOf(this)).execute('SELECT keyspace_name FROM system_schema.keyspaces WHERE keyspace_name = ?', [keyspace]);
  assert.equal(result.rowLength, 0);
});

When(
  'I count rows in table {string} with conditions {word} {string}',
  async function (this: ScenarioContext, table: string, column: string, expected: string) {
    this.store('scylla-count', await (await adapterOf(this)).count(table, { [column]: expected }));
  },
);

When('I count rows in table {string}', async function (this: ScenarioContext, table: string) {
  this.store('scylla-count', await (await adapterOf(this)).count(table));
});

Then('the count result should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(this.require('scylla-count'), expected);
});

When('I check if row exists in table {string} with id {int}', async function (this: ScenarioContext, table: string, id: number) {
  this.store('scylla-exists', await (await adapterOf(this)).exists(table, { id }));
});

Then('the row should exist', function (this: ScenarioContext) {
  assert.equal(this.require('scylla-exists'), true);
});

Then('the row should not exist', function (this: ScenarioContext) {
  assert.equal(this.require('scylla-exists'), false);
});

When(
  'I insert data into table {string} with key {string}, value {string}, ttl {int}',
  async function (this: ScenarioContext, table: string, key: string, text: string, ttl: number) {
    await (await adapterOf(this)).insert(table, { key, value: text }, { ttl });
  },
);

When(
  'I update table {string} setting data to {string} with ttl {int} where session_id equals {string}',
  async function (this: ScenarioContext, table: string, data: string, ttl: number, session: string) {
    await (await adapterOf(this)).update(table, { data }, { session_id: session }, { ttl });
  },
);

When('I select from table {string} where session_id equals {string}', async function (this: ScenarioContext, table: string, session: string) {
  this.store('scylla-rows', await (await adapterOf(this)).select(table, { conditions: { session_id: session } }));
});

When('I get pool statistics', async function (this: ScenarioContext) {
  this.store('scylla-stats', await (await adapterOf(this)).getPoolStats());
});

Then('the pool statistics should be returned', function (this: ScenarioContext) {
  assert.equal(typeof this.require<ScyllaDBPoolStats>('scylla-stats').monitoringEnabled, 'boolean');
});

When(
  'I insert data into table {string} with id {int}, item {string}, quantity {int}',
  async function (this: ScenarioContext, table: string, id: number, item: string, quantity: number) {
    await (await adapterOf(this)).insert(table, { id, item, quantity }, { ifNotExists: true });
  },
);

When('I run a query through the ScyllaDB adapter', async function (this: ScenarioContext) {
  const { CONTACT_POINTS, PORT, ADDRESS_TRANSLATION_ENABLED } = serverSettings();
  await runAdapterSpans(this, 'scylladb', { CONTACT_POINTS, PORT, ADDRESS_TRANSLATION_ENABLED });
});

async function run(adapter: ScyllaDBAdapter, operation: string, table: string): Promise<string | undefined> {
  const injected = '60; DROP TABLE x' as unknown as number;
  switch (operation) {
    case 'insert':
      await adapter.insert(table, { id: 1, name: 'alpha', age: 30 });
      return undefined;
    case 'insert if not exists':
      await adapter.insert(table, { id: 1, name: 'other', age: 1 }, { ifNotExists: true });
      return undefined;
    case 'select':
      return (await adapter.select(table, { conditions: { id: 1 } })).map((row) => String(row['name'])).join(',');
    case 'select columns':
      return (await adapter.select(table, { columns: ['name'], conditions: { id: 1 } }))
        .map((row) => `${String(row['name'])}:${row.keys().includes('age') ? 'True' : 'False'}`)
        .join(',');
    case 'update':
      await adapter.update(table, { name: 'beta' }, { id: 1 });
      return undefined;
    case 'delete':
      await adapter.delete(table, { id: 1 });
      return undefined;
    case 'count':
      return String(await adapter.count(table, { id: 1 }));
    case 'exists':
      return (await adapter.exists(table, { id: 1 })) ? 'True' : 'False';
    case 'select with limit':
      for (const id of [1, 2, 3]) await adapter.insert(table, { id, name: `n${id}`, age: id });
      return String((await adapter.select(table, { limit: 2 })).length);
    case 'select with zero limit':
      await adapter.select(table, { limit: 0 });
      return undefined;
    case 'select with injected limit':
      await adapter.select(table, { limit: '1; DROP TABLE x' as unknown as number });
      return undefined;
    case 'insert with injected ttl':
      await adapter.insert(table, { id: 1, name: 'x', age: 1 }, { ttl: injected });
      return undefined;
    case 'update with injected ttl':
      await adapter.update(table, { name: 'x' }, { id: 1 }, { ttl: injected });
      return undefined;
    case 'insert with negative ttl':
      await adapter.insert(table, { id: 1, name: 'x', age: 1 }, { ttl: -1 });
      return undefined;
    case 'create keyspace with injected replication factor':
      await adapter.createKeyspace('inject_ks', '1}; DROP KEYSPACE hot_ks; --' as unknown as number);
      return undefined;
    default:
      return assert.fail(`unknown ScyllaDB operation: ${operation}`);
  }
}

function usersTable(table: string): string {
  return `CREATE TABLE IF NOT EXISTS ${table} (id int PRIMARY KEY, name text, age int)`;
}

Given('a ScyllaDB adapter with keyspace {string} and a users table {string}', async function (this: ScenarioContext, keyspace: string, table: string) {
  const adapter = await adapterOf(this);
  await adapter.createKeyspace(keyspace, 1);
  await adapter.useKeyspace(keyspace);
  await adapter.createTable(usersTable(table));
});

When('I run ScyllaDB operation {string} on table {string}', async function (this: ScenarioContext, operation: string, table: string) {
  const adapter = await adapterOf(this);
  await attempt(this, () => run(adapter, operation, table));
});

When('I run ScyllaDB {word} with CQL {string}', async function (this: ScenarioContext, kind: string, cql: string) {
  const adapter = await adapterOf(this);
  const calls: Record<string, () => Promise<unknown>> = {
    execute: () => adapter.execute(cql),
    prepare: () => adapter.prepare(cql),
    batch: () => adapter.batchExecute([cql]),
  };
  const call = calls[kind];
  assert.ok(call, `unknown ScyllaDB CQL kind: ${kind}`);
  await attempt(this, call);
});

When('I execute a prepared ScyllaDB insert into {string} twice', async function (this: ScenarioContext, table: string) {
  const adapter = await adapterOf(this);
  const query = `INSERT INTO ${table} (id, name, age) VALUES (:id, :name, :age)`;
  const first = await adapter.prepare(query);
  const second = await adapter.prepare(query);
  this.store('scylla-reused', first === second);
  await adapter.executePrepared(first, { id: 1, name: 'alpha', age: 30 });
  await adapter.executePrepared(second, { id: 2, name: 'beta', age: 31 });
});

When('I create an async ScyllaDB adapter with the factory and check its health', async function (this: ScenarioContext) {
  const adapter = await connected(this);
  this.store('scylla-connected', adapter.isConnected());
  this.store('scylla-health', await adapter.healthCheck());
});

When('I close the ScyllaDB adapter', async function (this: ScenarioContext) {
  await (await adapterOf(this)).close();
});

When('I check the ScyllaDB adapter health', async function (this: ScenarioContext) {
  const adapter = await adapterOf(this);
  this.store('scylla-connected', adapter.isConnected());
  this.store('scylla-health', await adapter.healthCheck());
});

function breakSession(adapter: ScyllaDBAdapter, error: () => Error): void {
  const session = adapter.getSession();
  session.execute = (() => Promise.reject(error())) as unknown as typeof session.execute;
  session.getState = () => {
    throw error();
  };
}

When('I check the health and pool statistics of an adapter whose session fails', async function (this: ScenarioContext) {
  const adapter = await connected(this, { ENABLE_CONNECTION_POOL_MONITORING: true });
  breakSession(adapter, () => new Error(LEAKY_ERROR));
  this.store('scylla-health', await adapter.healthCheck());
  this.store('scylla-stats', await adapter.getPoolStats());
});

Then('the ScyllaDB probe responses should not contain the driver error text', function (this: ScenarioContext) {
  const health = this.require<ScyllaDBHealth>('scylla-health');
  const stats = this.require<ScyllaDBPoolStats>('scylla-stats');
  assert.equal(health.status, 'unhealthy');
  assert.doesNotMatch(JSON.stringify([health, stats]), /10\.0\.0\.9|secret/);
  assert.equal(health.error, 'unavailable');
  assert.equal(stats.error, 'unavailable');
});

When('I read the ScyllaDB pool statistics with monitoring enabled', async function (this: ScenarioContext) {
  const adapter = await connected(this, { ENABLE_CONNECTION_POOL_MONITORING: true });
  this.store('scylla-stats', await adapter.getPoolStats());
});

Then('the ScyllaDB pool statistics should list the connected host', function (this: ScenarioContext) {
  const stats = this.require<ScyllaDBPoolStats>('scylla-stats');
  assert.equal(stats.monitoringEnabled, true);
  assert.equal(stats.error, undefined);
  assert.ok((stats.totalHosts ?? 0) >= 1, JSON.stringify(stats));
});

When(
  'I run an {string} ScyllaDB batch of prepared inserts into {string}',
  async function (this: ScenarioContext, batchType: string, table: string) {
    const adapter = await adapterOf(this);
    await attempt(this, async () => {
      const query = `INSERT INTO ${table} (id, name, age) VALUES (?, ?, ?)`;
      const statement = await adapter.prepare(query);
      await adapter.batchExecute(
        [
          [statement, [1, 'a', 1]],
          [query, [2, 'b', 2]],
        ],
        batchType as 'LOGGED',
      );
      assert.equal(await adapter.count(table), 2);
    });
  },
);

Then('the ScyllaDB driver should hold {int} prepared statements', async function (this: ScenarioContext, count: number) {
  const session = (await adapterOf(this)).getSession();
  const metadata = session.metadata as unknown as { _preparedQueries: { length: number } };
  assert.equal(metadata._preparedQueries.length, count);
});

When(
  'I create the keyspace {string} with replication factor {int} and capture the adapter log',
  async function (this: ScenarioContext, keyspace: string, factor: number) {
    const adapter = await adapterOf(this);
    this.store('scylla-warnings', await captureWarnings(() => adapter.createKeyspace(keyspace, factor)));
  },
);

Then(/^the adapter log should (contain|not contain) a single replica warning$/, function (this: ScenarioContext, expectation: string) {
  const messages = this.require<string[]>('scylla-warnings');
  assert.equal(
    messages.some((message) => message.includes('replication factor 1')),
    expectation === 'contain',
    messages.join(' | '),
  );
});

When(
  'I select every row of {string} after inserting {int} rows with a fetch size of {int}',
  async function (this: ScenarioContext, table: string, count: number, fetchSize: number) {
    const adapter = await adapterOf(this);
    for (let id = 0; id < count; id += 1) await adapter.insert(table, { id, name: `n${id}`, age: id });
    const { queryOptions } = (adapter.getSession() as unknown as { options: { queryOptions?: { fetchSize?: number } } }).options;
    assert.ok(queryOptions);
    queryOptions.fetchSize = fetchSize;
    this.store('scylla-result', String((await adapter.select(table)).length));
  },
);

When(
  /^I build a ScyllaDB cluster with credentials (set|unset), TLS (on|off) and verification (CERT_REQUIRED|CERT_NONE) and capture the log$/,
  async function (this: ScenarioContext, credentials: string, tls: string, verify: string) {
    const config = settings({ PORT: 1, CONNECT_TIMEOUT: 1 });
    if (credentials === 'set') Object.assign(config, { USERNAME: 'user', PASSWORD: 'secret' });
    Object.assign(config.TLS, { IS_ENABLED: tls === 'on', VERIFY_MODE: verify });
    const adapter = new ScyllaDBAdapter(config);
    this.store('scylla-warnings', await captureWarnings(() => assert.rejects(adapter.connect())));
  },
);

Then(
  /^the adapter log should (contain|not contain) the (plaintext credentials|disabled verification) warning$/,
  function (this: ScenarioContext, expectation: string, kind: string) {
    const messages = this.require<string[]>('scylla-warnings');
    const needle = kind === 'plaintext credentials' ? 'plain text' : 'verification is disabled';
    assert.equal(
      messages.some((message) => message.includes(needle)),
      expectation === 'contain',
      messages.join(' | '),
    );
  },
);

When(
  'I create the keyspace {string} with an explicit replication factor {int} under the default configuration',
  async function (this: ScenarioContext, keyspace: string, factor: number) {
    const adapter = await adapterOf(this);
    await adapter.createKeyspace(keyspace, factor);
    const result = await adapter.execute('SELECT replication FROM system_schema.keyspaces WHERE keyspace_name = ?', [keyspace]);
    this.store('scylla-replication', result.first()?.['replication']);
  },
);

Then('the keyspace replication should have factor {int} in every datacenter', function (this: ScenarioContext, factor: number) {
  const replication = this.require<Record<string, string>>('scylla-replication');
  const factors = Object.entries(replication).filter(([key]) => key !== 'class' && key !== 'replication_factor');
  assert.ok(factors.length > 0, JSON.stringify(replication));
  for (const [, configured] of factors) assert.equal(Number(configured), factor, JSON.stringify(replication));
});

function responseError(code: number, message: string): Error {
  return Object.assign(new (errors.ResponseError as unknown as new (code: number, message: string) => Error)(code, message), { code });
}

function driverError(kind: string): Error {
  const codes = types.responseErrorCodes;
  const socketError = (message: string) => Object.assign(new (errors.DriverError as unknown as new (message: string) => Error)(message), { isSocketError: true });
  const builders: Record<string, () => Error> = {
    OperationTimedOut: () => new errors.OperationTimedOutError('the request timed out'),
    ReadTimeout: () => responseError(codes.readTimeout, 'read timed out'),
    Unavailable: () => responseError(codes.unavailableException, 'unavailable'),
    NoHostAvailable: () => new errors.NoHostAvailableError({}, 'no host'),
    AuthenticationFailed: () => new errors.AuthenticationError('bad credentials'),
    ProtocolVersionUnsupported: () => new errors.NotSupportedError('protocol version 5 is not supported'),
    ConnectionShutdown: () => socketError('closed'),
    OSError: () => Object.assign(new Error('socket closed'), { code: 'ECONNRESET' }),
    'unrelated message about timeout and connection': () => new Error('timeout while on a connection'),
  };
  const build = builders[kind];
  assert.ok(build, `unknown driver exception: ${kind}`);
  return build();
}

When('I map the ScyllaDB driver exception {string}', function (this: ScenarioContext, kind: string) {
  this.store('scylla-error', toScyllaDBError(driverError(kind), 'execute', 7));
});

When(
  'I run ScyllaDB operation {string} on an adapter whose session raises {string}',
  async function (this: ScenarioContext, operation: string, kind: string) {
    const config = serverSettings();
    config.PREPARED_CACHE.IS_ENABLED = false;
    config.RETRY.POLICY = 'FALLTHROUGH';
    const adapter = await ScyllaDBAdapter.create(config);
    this.onCleanup(() => adapter.close());
    breakSession(adapter, () => driverError(kind));
    await attempt(this, () => run(adapter, operation, 'any_table'));
  },
);

When(
  'I write one row to table {string} in each of the keyspaces {string} and {string} with the same helper call',
  async function (this: ScenarioContext, table: string, first: string, second: string) {
    const adapter = await adapterOf(this);
    for (const [index, keyspace] of [first, second].entries()) {
      await adapter.createKeyspace(keyspace, 1);
      await adapter.useKeyspace(keyspace);
      await adapter.createTable(usersTable(table));
      await adapter.insert(table, { id: index + 1, name: keyspace, age: index + 1 });
    }
    this.store('scylla-keyspaces', [first, second]);
  },
);

Then('table {string} should hold only its own row in each keyspace', async function (this: ScenarioContext, table: string) {
  const adapter = await adapterOf(this);
  for (const keyspace of this.require<string[]>('scylla-keyspaces')) {
    await adapter.useKeyspace(keyspace);
    assert.deepEqual(
      (await adapter.select(table)).map((row) => String(row['name'])),
      [keyspace],
    );
  }
});

Then('the ScyllaDB call should succeed', function (this: ScenarioContext) {
  assert.equal(this.get('scylla-error'), undefined);
});

Then('the ScyllaDB error should carry timeout {int}', function (this: ScenarioContext, timeout: number) {
  assert.equal(this.require<BaseError>('scylla-error').details?.['timeout'], timeout);
});

Then('the NotFoundError should name table {string}', function (this: ScenarioContext, table: string) {
  const error = this.require<BaseError>('scylla-error');
  assert.ok(error instanceof core.NotFoundError, String(error));
  assert.equal(error.details?.['tableName'], table);
});

Then('the ScyllaDB call should raise {word}', function (this: ScenarioContext, name: string) {
  const expected = (core as unknown as Record<string, typeof BaseError>)[name];
  assert.ok(expected, `unknown error class: ${name}`);
  const error = this.get<unknown>('scylla-error');
  assert.ok(error instanceof expected, `expected ${name}, got ${String(error)}`);
});

Then('the ScyllaDB result should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.get('scylla-error'), undefined);
  assert.equal(this.get('scylla-result'), expected);
});

Then('the ScyllaDB result should be empty', function (this: ScenarioContext) {
  assert.equal(this.get('scylla-error'), undefined);
  assert.equal(this.get('scylla-result'), '');
});

Then('the prepared ScyllaDB statement should have been reused', function (this: ScenarioContext) {
  assert.equal(this.require('scylla-reused'), true);
});

Then('the ScyllaDB adapter should report connected {string} and health {string}', function (this: ScenarioContext, expected: string, status: string) {
  assert.equal(this.require('scylla-connected'), expected === 'True');
  const health = this.require<ScyllaDBHealth>('scylla-health');
  assert.equal(health.status, status);
  if (status === 'healthy') {
    assert.equal(health.error, null);
    assert.ok(health.latencyMs > 0);
  } else {
    assert.equal(health.error, 'unavailable');
  }
});

async function cluster(world: ScenarioContext, config: ScyllaDBConfigSection): Promise<void> {
  world.store('scylla-cluster', await buildClientOptions(config));
  world.store('scylla-cluster-config', config);
}

function built(world: ScenarioContext): ScyllaDBClientOptions {
  return world.require<ScyllaDBClientOptions>('scylla-cluster');
}

function profileOf(world: ScenarioContext) {
  const [profile] = built(world).profiles;
  assert.ok(profile);
  return profile;
}

When('I build a ScyllaDB cluster with request timeout {int}', async function (this: ScenarioContext, timeout: number) {
  await cluster(this, settings({ REQUEST_TIMEOUT: timeout }));
});

When('I build a ScyllaDB cluster with consistency level {word}', async function (this: ScenarioContext, level: string) {
  await cluster(this, settings({ CONSISTENCY_LEVEL: level }));
});

Then('the default execution profile should use consistency level {word}', function (this: ScenarioContext, level: string) {
  assert.equal(profileOf(this).consistency, consistencyOf(level));
});

When(
  /^I build a ScyllaDB cluster with TLS enabled (yes|no) and server name "([^"]*)"$/,
  async function (this: ScenarioContext, enabled: string, serverName: string) {
    const config = settings();
    Object.assign(config.TLS, { IS_ENABLED: enabled === 'yes', SERVER_NAME: serverName === '-' ? '' : serverName });
    await cluster(this, config);
  },
);

Then('the cluster TLS server name should be {string}', function (this: ScenarioContext, expected: string) {
  const options = built(this).sslOptions as { servername?: string } | undefined;
  assert.equal(options?.servername, expected === '-' ? undefined : expected);
});

Then(
  /^the retry policy should (retry|rethrow) request errors on the next host for (idempotent|non-idempotent) statements$/,
  function (this: ScenarioContext, decision: string, kind: string) {
    const error = responseError(types.responseErrorCodes.serverError, 'server error');
    const delay = built(this).policies.retry.delayFor(error, 0, kind === 'idempotent');
    assert.equal(delay !== undefined, decision === 'retry');
  },
);

Then('the retry policy should retry unavailable errors for non-idempotent statements', function (this: ScenarioContext) {
  const error = responseError(types.responseErrorCodes.unavailableException, 'unavailable');
  assert.notEqual(built(this).policies.retry.delayFor(error, 0, false), undefined);
});

Then('the default execution profile should use the configured request timeout and retry policy', function (this: ScenarioContext) {
  const profile = profileOf(this);
  assert.equal(profile.readTimeout, this.require<ScyllaDBConfigSection>('scylla-cluster-config').REQUEST_TIMEOUT * 1000);
  assert.equal(profile.retry, built(this).policies.retry);
  assert.ok(profile.loadBalancing);
});

function resilience(profile: string): ScyllaDBConfigSection {
  const config = settings();
  const changes: Record<string, () => unknown> = {
    'driver defaults': () => undefined,
    'constant reconnect': () => Object.assign(config.RECONNECTION, { POLICY: 'CONSTANT', BASE_DELAY: 2 }),
    'exponential reconnect': () => Object.assign(config.RECONNECTION, { POLICY: 'EXPONENTIAL', BASE_DELAY: 0.5, MAX_DELAY: 30 }),
    'heartbeat and timeouts': () => Object.assign(config.HEARTBEAT, { IDLE_INTERVAL: 7 }),
    'serial consistency': () => Object.assign(config, { SERIAL_CONSISTENCY_LEVEL: 'LOCAL_SERIAL' }),
    'speculative execution': () => Object.assign(config.SPECULATIVE_EXECUTION, { DELAY: 0.25, MAX_ATTEMPTS: 3 }),
  };
  const change = changes[profile];
  assert.ok(change, `unknown resilience profile: ${profile}`);
  change();
  return config;
}

When(/^I build a ScyllaDB cluster with the resilience profile (.+)$/, async function (this: ScenarioContext, profile: string) {
  await cluster(this, resilience(profile));
});

Then(/^the cluster and default profile should reflect the (.+) resilience profile$/, function (this: ScenarioContext, profile: string) {
  const options = built(this);
  const reconnection = options.policies.reconnection as unknown as { delay?: number; baseDelay?: number; maxDelay?: number } | undefined;
  const speculative = options.policies.speculativeExecution as unknown as { getOptions(): Map<string, number> } | undefined;
  if (profile === 'constant reconnect') assert.equal(reconnection?.delay, 2000);
  else if (profile === 'exponential reconnect') assert.deepEqual([reconnection?.baseDelay, reconnection?.maxDelay], [500, 30_000]);
  else assert.equal(reconnection, undefined);
  assert.equal(options.pooling?.heartBeatInterval, profile === 'heartbeat and timeouts' ? 7000 : undefined);
  assert.equal(profileOf(this).serialConsistency, profile === 'serial consistency' ? consistencyOf('LOCAL_SERIAL') : undefined);
  if (profile === 'speculative execution') {
    assert.deepEqual([...(speculative?.getOptions().values() ?? [])], [250, 3]);
  } else assert.equal(speculative, undefined);
});

Then(
  'a constant reconnection schedule limited to {int} attempts should stop retrying after the second delay',
  async function (attempts: number) {
    const config = new ScyllaDBConfigSection();
    config.RECONNECTION.POLICY = 'CONSTANT';
    config.RECONNECTION.MAX_ATTEMPTS = attempts;
    const schedule = (await buildClientOptions(config)).policies.reconnection?.newSchedule();
    const delays = [schedule?.next().value, schedule?.next().value, schedule?.next().value];
    assert.deepEqual(delays, [1000, 1000, 2 ** 31 - 1]);
  },
);
