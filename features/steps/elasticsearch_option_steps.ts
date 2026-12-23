import assert from 'node:assert/strict';
import type { ElasticsearchConfigSection } from '@archinest/core';
import type { ElasticsearchAdapter } from '@archinest/elasticsearch';
import { Given, Then, When } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { captureError, errorName } from '../test_helpers.js';
import { createElastic, elastic, elasticConfig, scenarioConfig } from './elasticsearch_support.js';

function apply(config: ElasticsearchConfigSection, field: string, value: string): void {
  if (field === 'NODE_SELECTOR_CLASS') config.NODE_SELECTOR_CLASS = value as 'random';
  else if (field === 'DEAD_NODE_BACKOFF_FACTOR') config.DEAD_NODE_BACKOFF_FACTOR = Number(value);
  else if (field === 'MIN_DELAY_BETWEEN_SNIFFING') config.SNIFFING.MIN_DELAY = Number(value);
  else if (field === 'SNIFF_BEFORE_REQUESTS') config.SNIFFING.BEFORE_REQUESTS = value === 'true';
  else if (field === 'BEARER_AUTH') Object.assign(config.AUTH, { USER_NAME: '', PASSWORD: '', BEARER: value });
  else if (field === 'OPAQUE_ID') config.OPAQUE_ID = value;
  else if (field === 'HEADERS') config.HEADERS = Object.fromEntries([value.split('=', 2) as [string, string]]);
  else if (field === 'SSL_VERSION') {
    config.HOSTS = ['https://localhost:9200'];
    config.TLS.VERSION = value as 'TLSv1_3';
  } else if (field === 'CLOUD_ID') {
    config.CLOUD_ID = `test:${Buffer.from(`${value}$es-id$kibana-id`).toString('base64')}`;
  } else if (field === 'IGNORE_STATUS') config.IGNORE_STATUS = value.split(',').map(Number);
  else throw new Error(`unknown Elasticsearch setting "${field}"`);
}

interface Connection {
  url: URL;
  headers: Record<string, string>;
  tls: { minVersion?: string } | null;
}

function internals(adapter: ElasticsearchAdapter): { transport: object; connection: Connection; pool: object } {
  const pool = adapter.client.connectionPool;
  return { transport: adapter.client.transport, pool, connection: pool.connections[0] as unknown as Connection };
}

function symbolValue(target: object, description: string): unknown {
  const key = Object.getOwnPropertySymbols(target).find((symbol) => symbol.description === description);
  assert.ok(key, `the client has no "${description}" option`);
  return Reflect.get(target, key);
}

Given('an Elasticsearch config with {string} set to {string}', function (this: ScenarioContext, field: string, value: string) {
  apply(scenarioConfig(this), field, value);
});

When('I create the Elasticsearch adapter from that config', function (this: ScenarioContext) {
  createElastic(this, scenarioConfig(this));
});

Then('the client should apply {string} as {string}', function (this: ScenarioContext, field: string, value: string) {
  const { transport, connection, pool } = internals(elastic(this));
  const headers = symbolValue(transport, 'headers') as Record<string, string>;
  if (field === 'NODE_SELECTOR_CLASS') {
    assert.equal((symbolValue(transport, 'node selector') as { name: string }).name, 'randomNode');
  } else if (field === 'DEAD_NODE_BACKOFF_FACTOR') {
    assert.equal(Reflect.get(pool, 'resurrectTimeout'), Number(value) * 1000);
  } else if (field === 'MIN_DELAY_BETWEEN_SNIFFING') {
    assert.equal(symbolValue(transport, 'sniff interval'), Number(value) * 1000);
  } else if (field === 'BEARER_AUTH') {
    assert.equal(connection.headers['authorization'], `Bearer ${value}`);
  } else if (field === 'OPAQUE_ID') {
    assert.equal(headers['x-opaque-id'], value);
  } else if (field === 'HEADERS') {
    const [name = '', expected] = value.split('=', 2);
    assert.equal(headers[name.toLowerCase()], expected);
  } else if (field === 'SSL_VERSION') {
    assert.equal(connection.tls?.minVersion, value.replace('_', '.'));
  } else {
    assert.equal(connection.url.hostname, `es-id.${value}`);
  }
});

When('I get a missing document through that adapter', async function (this: ScenarioContext) {
  const adapter = elastic(this);
  if (!(await adapter.indexExists('test-index'))) await adapter.createIndex('test-index');
  this.store(
    'elastic_error',
    await captureError(async () => this.store('elastic_missing', await adapter.get('test-index', 'missing-document'))),
  );
});

Then('no Elasticsearch error should be raised', function (this: ScenarioContext) {
  assert.equal(this.get('elastic_error'), undefined);
});

Then('the Elasticsearch response status should be {int}', function (this: ScenarioContext, status: number) {
  assert.equal(status, 404);
  assert.equal(this.require<Record<string, unknown>>('elastic_missing')['found'], false);
});

Then('the Elasticsearch error kind should be {string}', function (this: ScenarioContext, kind: string) {
  assert.equal(errorName(this.get('elastic_error')), kind.replace('ArchiPy ', ''));
});

When(
  /^I (index a document without an id|index a document with an id|run a scripted update|run a plain update) through an adapter that records retry options$/,
  async function (this: ScenarioContext, operation: string) {
    const adapter = elastic(this);
    await adapter.index('test-index', { title: 'retry', count: 0 }, 'retry-doc', { refresh: true });
    const transport = adapter.client.transport;
    const original = transport.request.bind(transport) as (...args: unknown[]) => Promise<unknown>;
    const recorded: (number | undefined)[] = [];
    Reflect.set(transport, 'request', (params: unknown, options: { maxRetries?: number } = {}) => {
      recorded.push(options.maxRetries);
      return original(params, options);
    });
    if (operation === 'index a document without an id') await adapter.index('test-index', { title: 'retry' });
    else if (operation === 'index a document with an id') await adapter.index('test-index', { title: 'retry' }, 'retry-doc');
    else if (operation === 'run a scripted update') {
      await adapter.update('test-index', 'retry-doc', undefined, { script: { source: 'ctx._source.title = "scripted"' } });
    } else await adapter.update('test-index', 'retry-doc', { title: 'plain' });
    this.store('elastic_retries', recorded.at(-1));
  },
);

Then(/^retries should be (disabled|enabled) for that call$/, function (this: ScenarioContext, state: string) {
  const recorded = this.get<number | undefined>('elastic_retries');
  if (state === 'disabled') assert.equal(recorded, 0);
  else assert.notEqual(recorded, 0);
});

Given('an Elasticsearch cluster with security enabled', async function (this: ScenarioContext) {
  await elastic(this).client.security.putUser({ username: 'elastic-user', password: 'elastic-pass', roles: ['superuser'] });
});

When('I connect with username {string} and password {string}', async function (this: ScenarioContext, username: string, password: string) {
  const config = elasticConfig();
  Object.assign(config.AUTH, { USER_NAME: username, PASSWORD: password });
  this.store('elastic_connected', await createElastic(this, config).ping());
});

Then('the Elasticsearch connection should be successful', function (this: ScenarioContext) {
  assert.equal(this.get('elastic_connected'), true);
});

Then('I should be able to perform operations on the cluster', async function (this: ScenarioContext) {
  const response = await elastic(this).index('secured-index', { title: 'secured' }, '1');
  assert.ok(['created', 'updated'].includes(String(response['result'])));
});
