import assert from 'node:assert/strict';
import type { ElasticsearchBulkAction, ElasticsearchHit, ElasticsearchResponse } from '@archinest/elasticsearch';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { runAdapterSpans } from '../test_apm.js';
import { captureError, eventually } from '../test_helpers.js';
import { elastic, elasticConfig, ensureIndex } from './elasticsearch_support.js';

function result(world: ScenarioContext, key: string): ElasticsearchResponse {
  return world.require<ElasticsearchResponse>(key);
}

async function refresh(world: ScenarioContext, index: string): Promise<void> {
  await elastic(world).client.indices.refresh({ index });
}

async function source(world: ScenarioContext, index: string, id: string): Promise<Record<string, unknown>> {
  return (await elastic(world).get(index, id))['_source'] as Record<string, unknown>;
}

async function search(world: ScenarioContext, index: string, text: string): Promise<void> {
  await refresh(world, index);
  world.store('elastic_search', await elastic(world).search(index, { query: { match: { title: text } } }));
}

export const hits = (world: ScenarioContext): ElasticsearchHit[] => (result(world, 'elastic_search')['hits'] as { hits: ElasticsearchHit[] }).hits;

Given('an Elasticsearch cluster is running', async function (this: ScenarioContext) {
  await eventually(async () => (await elastic(this).ping()) || undefined, { timeoutMs: 60_000, description: 'Elasticsearch' });
});

Given('document type {string} is configured for index {string}', function (this: ScenarioContext, type: string, index: string) {
  this.store('elastic_document_type', { type, index });
});

Given('a valid Elasticsearch client connection', function (this: ScenarioContext) {
  elastic(this);
});

Given('index {string} exists', async function (this: ScenarioContext, index: string) {
  await ensureIndex(this, index);
});

Given(
  /^a document exists in "([^"]*)" with id "([^"]*)" and content '(.*)'$/,
  async function (this: ScenarioContext, index: string, id: string, content: string) {
    await ensureIndex(this, index);
    await elastic(this).index(index, JSON.parse(content) as Record<string, unknown>, id, { refresh: true });
  },
);

When(
  /^I index a document with id "([^"]*)" and content '(.*)' into "([^"]*)"$/,
  async function (this: ScenarioContext, id: string, content: string, index: string) {
    this.store('elastic_index', await elastic(this).index(index, JSON.parse(content) as Record<string, unknown>, id));
    this.store('elastic_expected', JSON.parse(content) as unknown);
  },
);

When('I search for {string} in {string}', async function (this: ScenarioContext, text: string, index: string) {
  await search(this, index, text);
});

When(
  /^I update document "([^"]*)" in "([^"]*)" with content '(.*)'$/,
  async function (this: ScenarioContext, id: string, index: string, content: string) {
    const { doc } = JSON.parse(content) as { doc: Record<string, unknown> };
    this.store('elastic_update', await elastic(this).update(index, id, doc));
    this.store('elastic_updated', { index, id, doc });
  },
);

When('I delete document {string} from {string}', async function (this: ScenarioContext, id: string, index: string) {
  this.store('elastic_delete', await elastic(this).delete(index, id, { refresh: true }));
  this.store('elastic_deleted', { index, id });
});

When(
  'I create index {string} with {int} shard and {int} replica',
  async function (this: ScenarioContext, index: string, shards: number, replicas: number) {
    const settings = { number_of_shards: shards, number_of_replicas: replicas };
    this.store('elastic_create_index', await elastic(this).createIndex(index, { settings }));
  },
);

When('I delete index {string}', async function (this: ScenarioContext, index: string) {
  this.store('elastic_delete_index', await elastic(this).deleteIndex(index));
});

When('I perform a bulk operation with:', async function (this: ScenarioContext, table: DataTable) {
  const rows = table.hashes() as { action: 'index' | 'update' | 'delete'; id: string; index: string; document: string }[];
  const actions: ElasticsearchBulkAction[] = rows.map(({ action, id, index, document }) => {
    const content = document === '' ? {} : (JSON.parse(document) as Record<string, unknown>);
    const header = { _op_type: action, _index: index, _id: id };
    return action === 'index' ? { ...header, _source: content } : { ...header, ...content };
  });
  this.store('elastic_bulk', await elastic(this).bulk(actions, { refresh: true }));
  this.store('elastic_bulk_rows', rows);
});

When('I scan {string} for query {string}', async function (this: ScenarioContext, index: string, text: string) {
  await refresh(this, index);
  const found: ElasticsearchHit[] = [];
  for await (const hit of elastic(this).scan({ query: { match: { title: text } } }, { index })) found.push(hit);
  this.store('elastic_scan', found);
});

When(
  'I search {string} for {string} with size {int} as a keyword argument',
  async function (this: ScenarioContext, index: string, text: string, size: number) {
    await refresh(this, index);
    const warnings: Error[] = [];
    const listener = (warning: Error): void => void warnings.push(warning);
    process.on('warning', listener);
    this.onCleanup(() => void process.off('warning', listener));
    const query = { query: { match: { title: text } } };
    this.store('elastic_query', query);
    this.store('elastic_query_copy', structuredClone(query));
    this.store('elastic_search', await elastic(this).search(index, query, { size }));
    this.store('elastic_warnings', warnings);
  },
);

When(
  'I create index {string} with settings in the body and mappings as a keyword argument',
  async function (this: ScenarioContext, index: string) {
    const warnings: Error[] = [];
    const listener = (warning: Error): void => void warnings.push(warning);
    process.on('warning', listener);
    this.onCleanup(() => void process.off('warning', listener));
    this.store(
      'elastic_create_index',
      await elastic(this).createIndex(index, { settings: { number_of_replicas: 0 } }, {
        mappings: { properties: { title: { type: 'text' } } },
      }),
    );
    this.store('elastic_warnings', warnings);
  },
);

Then('the indexing operation should succeed', function (this: ScenarioContext) {
  assert.ok(['created', 'updated'].includes(String(result(this, 'elastic_index')['result'])));
});

Then('the document should be retrievable by id {string} from {string}', async function (this: ScenarioContext, id: string, index: string) {
  assert.deepEqual(await source(this, index, id), this.require('elastic_expected'));
});

Then('the search should return at most {int} hit', function (this: ScenarioContext, count: number) {
  assert.ok(hits(this).length <= count);
});

Then('the hit should contain field {string} with value {string}', function (this: ScenarioContext, field: string, value: string) {
  assert.ok(hits(this).some((hit) => hit._source?.[field] === value));
});

Then('the update operation should succeed', function (this: ScenarioContext) {
  assert.ok(['updated', 'noop'].includes(String(result(this, 'elastic_update')['result'])));
});

Then('the document should reflect the updated content when retrieved', async function (this: ScenarioContext) {
  const { index, id, doc } = this.require<{ index: string; id: string; doc: Record<string, unknown> }>('elastic_updated');
  const stored = await source(this, index, id);
  for (const [field, value] of Object.entries(doc)) assert.equal(stored[field], value);
});

Then('the delete operation should succeed', function (this: ScenarioContext) {
  assert.equal(result(this, 'elastic_delete')['result'], 'deleted');
});

Then('the document should not exist when searched for', async function (this: ScenarioContext) {
  const { index, id } = this.require<{ index: string; id: string }>('elastic_deleted');
  assert.equal(await elastic(this).exists(index, id), false);
});

Then('the index creation should succeed', function (this: ScenarioContext) {
  assert.equal(result(this, 'elastic_create_index')['acknowledged'], true);
});

Then('index {string} should exist in the cluster', async function (this: ScenarioContext, index: string) {
  assert.equal(await elastic(this).indexExists(index), true);
});

Then('the index deletion should succeed', function (this: ScenarioContext) {
  assert.equal(result(this, 'elastic_delete_index')['acknowledged'], true);
});

Then('index {string} should not exist in the cluster', async function (this: ScenarioContext, index: string) {
  assert.equal(await elastic(this).indexExists(index), false);
});

Then('the bulk operation should succeed', function (this: ScenarioContext) {
  const [succeeded, errors] = this.require<[number, unknown[]]>('elastic_bulk');
  assert.ok(succeeded > 0);
  assert.deepEqual(errors, []);
});

Then('all operations should be reflected in the index', async function (this: ScenarioContext) {
  const rows = this.require<{ action: string; id: string; index: string }[]>('elastic_bulk_rows');
  const expected = new Map(rows.map((row) => [`${row.index}/${row.id}`, row]));
  for (const { action, id, index } of expected.values()) {
    assert.equal(await elastic(this).exists(index, id), action !== 'delete', `${action} ${index}/${id}`);
  }
});

Then('the scan should return at least {int} hits', function (this: ScenarioContext, count: number) {
  assert.ok(this.require<unknown[]>('elastic_scan').length >= count);
});

Then('no Elasticsearch deprecation warning should be raised', function (this: ScenarioContext) {
  assert.deepEqual(this.require<Error[]>('elastic_warnings').map((warning) => warning.message), []);
});

Then('the search query passed to the adapter should be unchanged', function (this: ScenarioContext) {
  assert.deepEqual(this.require('elastic_query'), this.require('elastic_query_copy'));
});

When('I index and search a document through the Elasticsearch adapter', async function (this: ScenarioContext) {
  if (this.has('apm-target')) {
    const { HOSTS, REQUEST_TIMEOUT, AUTH } = elasticConfig();
    await runAdapterSpans(this, 'elasticsearch', {
      HOSTS,
      REQUEST_TIMEOUT,
      AUTH: { USER_NAME: AUTH.USER_NAME, PASSWORD: AUTH.PASSWORD },
    });
    return;
  }
  const adapter = elastic(this);
  await adapter.index('span-index', { title: 'span' }, '1', { refresh: true });
  await adapter.search('span-index', { query: { match: { title: 'span' } } });
});

When('I close the adapter', async function (this: ScenarioContext) {
  await elastic(this).close();
});

Then('the adapter should be closed', async function (this: ScenarioContext) {
  const error = await captureError(() => elastic(this).get('test-index', '1'));
  assert.ok(error !== undefined, 'the closed adapter still answers');
});

When('I bulk create the same document twice in chunks of {int} without raising', async function (this: ScenarioContext, chunkSize: number) {
  const action: ElasticsearchBulkAction = { _op_type: 'create', _index: 'test-bulk-chunks', _id: 'twice', title: 'bulk' };
  await elastic(this).client.delete({ index: 'test-bulk-chunks', id: 'twice' }, { ignore: [404] });
  this.store('elastic_bulk_chunks', await elastic(this).bulk([action, action], { chunkSize, raiseOnError: false, statsOnly: true }));
});

Then('one bulk item should be reported as failed', function (this: ScenarioContext) {
  assert.deepEqual(this.require<unknown>('elastic_bulk_chunks'), [1, 1]);
});
