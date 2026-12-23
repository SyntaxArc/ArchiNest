import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import {
  AggregationDto,
  HashDocumentUpsertDto,
  IndexSchemaDto,
  InvalidArgumentError,
  JsonDocumentUpsertDto,
  KnnQueryDto,
  NumericFieldConfig,
  RedisIndexType,
  SearchQueryDto,
  VectorAlgorithm,
  quotePhrase,
} from '@archinest/core';
import type { AggregationResult, SearchResultDto } from '@archinest/core';
import type { RedisSearchHandlePort } from '@archinest/redis';
import { hits as elasticsearchHits } from './elasticsearch_adapter_steps.js';
import type { ScenarioContext } from '../scenario_context.js';
import { eventually } from '../test_helpers.js';
import { redisOf } from './redis_adapter_steps.js';

interface CollectOutcome {
  alias: string;
  aliases: string[];
  result: AggregationResult;
}

function handleOf(world: ScenarioContext, indexName: string): RedisSearchHandlePort {
  return redisOf(world).searchIndex(indexName);
}

function lastHandle(world: ScenarioContext): RedisSearchHandlePort {
  return handleOf(world, world.require<string>('last-index-name'));
}

const vectorOf = (raw: string): number[] => JSON.parse(raw) as number[];

function schemaFor(indexType: string, algorithm: string = VectorAlgorithm.Hnsw): IndexSchemaDto {
  return IndexSchemaDto.validate({
    fields: [
      { fieldType: 'text', name: 'title' },
      { fieldType: 'tag', name: 'category' },
      { fieldType: 'vector', name: 'embedding', dim: 3, algorithm },
    ],
    indexType,
  });
}

async function createIndex(
  world: ScenarioContext,
  indexName: string,
  prefix: string,
  indexType: string,
  algorithm?: string,
): Promise<void> {
  const created = await handleOf(world, indexName).createIndex(schemaFor(indexType, algorithm), prefix);
  assert.equal(created, true);
  world.store('last-index-name', indexName);
}

async function upsert(
  world: ScenarioContext,
  docId: string,
  fields: Record<string, string>,
  vector: number[],
  indexType: string,
): Promise<void> {
  const handle = lastHandle(world);
  if (indexType === RedisIndexType.Hash) {
    await handle.upsertHash(docId, fields, 'embedding', vector);
    return;
  }
  await handle.upsertJson(docId, { ...fields, embedding: vector });
}

async function searchUntilIndexed(handle: RedisSearchHandlePort, query: SearchQueryDto): Promise<SearchResultDto> {
  let latest: SearchResultDto | undefined;
  await eventually(
    async () => {
      latest = await handle.search(query);
      return latest.hits.length > 0 ? latest : undefined;
    },
    { timeoutMs: 3000 },
  ).catch((error: unknown) => {
    if (latest === undefined) throw error;
  });
  assert.ok(latest);
  return latest;
}

async function runSearch(world: ScenarioContext, indexName: string, query: SearchQueryDto): Promise<void> {
  world.store('search-result', await searchUntilIndexed(handleOf(world, indexName), query));
}

async function aggregateUntilRows(handle: RedisSearchHandlePort, aggregation: AggregationDto): Promise<AggregationResult> {
  return eventually(async () => {
    const result = await handle.aggregate(aggregation);
    return result.rows.length > 0 ? result : undefined;
  });
}

const searchResult = (world: ScenarioContext): SearchResultDto => world.require<SearchResultDto>('search-result');

Given(
  /^search index "([^"]+)" exists with prefix "([^"]+)" for (HASH|JSON) documents$/,
  async function (this: ScenarioContext, indexName: string, prefix: string, indexType: string) {
    await createIndex(this, indexName, prefix, indexType);
  },
);

Given(
  /^search index "([^"]+)" exists with prefix "([^"]+)" and algorithm (\S+) for (HASH|JSON) documents$/,
  async function (this: ScenarioContext, indexName: string, prefix: string, algorithm: string, indexType: string) {
    await createIndex(this, indexName, prefix, indexType, algorithm);
  },
);

When(
  /^I create search index "([^"]+)" with prefix "([^"]+)" for (HASH|JSON) documents$/,
  async function (this: ScenarioContext, indexName: string, prefix: string, indexType: string) {
    await createIndex(this, indexName, prefix, indexType);
  },
);

When(
  /^I create search index "([^"]+)" with prefix "([^"]+)" and algorithm (\S+) for (HASH|JSON) documents$/,
  async function (this: ScenarioContext, indexName: string, prefix: string, algorithm: string, indexType: string) {
    await createIndex(this, indexName, prefix, indexType, algorithm);
  },
);

When(
  /^I upsert search document "([^"]+)" with title "([^"]+)" and vector "([^"]+)" for (HASH|JSON) documents$/,
  async function (this: ScenarioContext, docId: string, title: string, vector: string, indexType: string) {
    await upsert(this, docId, { title }, vectorOf(vector), indexType);
  },
);

Given(
  /^search document "([^"]+)" exists with title "([^"]+)" and vector "([^"]+)" for (HASH|JSON) documents$/,
  async function (this: ScenarioContext, docId: string, title: string, vector: string, indexType: string) {
    await upsert(this, docId, { title }, vectorOf(vector), indexType);
  },
);

Given(
  /^search document "([^"]+)" exists with title "([^"]+)" category "([^"]+)" and vector "([^"]+)" for (HASH|JSON) documents$/,
  async function (this: ScenarioContext, docId: string, title: string, category: string, vector: string, indexType: string) {
    await upsert(this, docId, { title, category }, vectorOf(vector), indexType);
    const query = SearchQueryDto.validate({ query: `@title:${quotePhrase(title)}`, returnFields: ['title'] });
    const result = await searchUntilIndexed(lastHandle(this), query);
    assert.ok(result.hits.some((hit) => hit.docId === docId), `document ${docId} was not indexed`);
  },
);

When(
  /^I search index "([^"]+)" for nearest vector "([^"]+)" with k (\d+)$/,
  async function (this: ScenarioContext, indexName: string, vector: string, k: string) {
    await runSearch(this, indexName, SearchQueryDto.fromKnn(vectorOf(vector), { k: Number(k), returnFields: ['title'] }));
  },
);

When(
  /^I search index "([^"]+)" for nearest vector "([^"]+)" with k (\d+) and shard_k_ratio ([\d.]+)$/,
  async function (this: ScenarioContext, indexName: string, vector: string, k: string, ratio: string) {
    const query = SearchQueryDto.validate({
      knn: { vector: vectorOf(vector), k: Number(k), returnFields: ['title'], runtime: { shardKRatio: Number(ratio) } },
    });
    await runSearch(this, indexName, query);
  },
);

When(
  /^I hybrid search index "([^"]+)" for text "([^"]+)" and vector "([^"]+)" with k (\d+)$/,
  async function (this: ScenarioContext, indexName: string, text: string, vector: string, k: string) {
    const options = { k: Number(k), returnFields: ['title'] };
    await runSearch(this, indexName, SearchQueryDto.fromHybrid(text, vectorOf(vector), options));
  },
);

When(
  /^I search index "([^"]+)" with the (text|hybrid) query and the text scorer "([^"]+)"$/,
  async function (this: ScenarioContext, indexName: string, kind: string, textScorer: string) {
    const query =
      kind === 'text'
        ? SearchQueryDto.validate({ query: 'database', textScorer, returnFields: ['title'] })
        : SearchQueryDto.fromHybrid('database', [0.8, 0.2, 0], { k: 1, textScorer, returnFields: ['title'] });
    try {
      const result = await searchUntilIndexed(handleOf(this, indexName), query);
      this.store('scorer-outcome', result.hits.length > 0 ? 'hits' : 'empty');
    } catch {
      this.store('scorer-outcome', 'rejected');
    }
  },
);

Then(/^the scorer search outcome should be "(hits|rejected)"$/, function (this: ScenarioContext, outcome: string) {
  assert.equal(this.require<string>('scorer-outcome'), outcome);
});

When(
  /^I search index "([^"]+)" for vectors within radius ([\d.]+) of "([^"]+)"$/,
  async function (this: ScenarioContext, indexName: string, radius: string, vector: string) {
    const options = { radius: Number(radius), returnFields: ['title'], scoreField: 'vector_distance', limit: 10 };
    await runSearch(this, indexName, SearchQueryDto.fromRange(vectorOf(vector), options));
  },
);

When(
  /^I search index "([^"]+)" for vectors within radius ([\d.]+) of "([^"]+)" filtered by "([^"]+)" in (and|or) mode$/,
  async function (
    this: ScenarioContext,
    indexName: string,
    radius: string,
    vector: string,
    filterExpr: string,
    filterMode: 'and' | 'or',
  ) {
    const options = { radius: Number(radius), filterExpr, filterMode, returnFields: ['title'], limit: 10 };
    await runSearch(this, indexName, SearchQueryDto.fromRange(vectorOf(vector), options));
  },
);

When(
  'I search index {string} with untrusted text {string} using {word}',
  async function (this: ScenarioContext, indexName: string, text: string, kind: string) {
    const query =
      kind === 'from_text'
        ? SearchQueryDto.fromText(text, { returnFields: ['title'] })
        : SearchQueryDto.validate({ query: quotePhrase(text), returnFields: ['title'] });
    this.store('search-result', await handleOf(this, indexName).search(query));
  },
);

Then(/^the search should return at least (\d+) hits?$/, function (this: ScenarioContext, count: string) {
  const found = this.get('search-result') === undefined ? elasticsearchHits(this) : searchResult(this).hits;
  assert.ok(found.length >= Number(count), `got ${found.length} hits`);
});

Then(/^the search should return exactly (\d+) hits?$/, function (this: ScenarioContext, count: string) {
  assert.equal(searchResult(this).hits.length, Number(count));
});

Then('the top hit id should be {string}', function (this: ScenarioContext, docId: string) {
  assert.equal(searchResult(this).hits[0]?.docId, docId);
});

When(/^I aggregate search index "([^"]+)" grouped by (category|title)$/, async function (this: ScenarioContext, indexName: string, field: string) {
  const aggregation = AggregationDto.validate({ groupBy: [`@${field}`], reduceFunction: 'COUNT', reduceField: 'total' });
  this.store('aggregation-result', await aggregateUntilRows(handleOf(this, indexName), aggregation));
});

Then(/^the aggregation should return at least (\d+) rows?$/, function (this: ScenarioContext, count: string) {
  assert.ok(this.require<AggregationResult>('aggregation-result').rows.length >= Number(count));
});

When('I drop search index {string}', async function (this: ScenarioContext, indexName: string) {
  await handleOf(this, indexName).dropIndex(true);
});

When(
  /^I add field "([^"]+)" as numeric to search index "([^"]+)" for (HASH|JSON) documents$/,
  async function (this: ScenarioContext, field: string, indexName: string, indexType: string) {
    const added = NumericFieldConfig.validate({ fieldType: 'numeric', name: field });
    assert.equal(await handleOf(this, indexName).alterSchemaAdd(added, indexType as RedisIndexType), true);
  },
);

When('I add alias {string} to search index {string}', async function (this: ScenarioContext, alias: string, indexName: string) {
  this.store('alias-result', await handleOf(this, indexName).addAlias(alias));
});

When('I delete alias {string} from search index {string}', async function (this: ScenarioContext, alias: string, indexName: string) {
  this.store('alias-result', await handleOf(this, indexName).deleteAlias(alias));
});

Then('the alias operation should succeed', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('alias-result'), true);
});

When('I delete document {string} from search index {string}', async function (this: ScenarioContext, docId: string, indexName: string) {
  await handleOf(this, indexName).deleteDocument(docId);
});

When(
  /^I upsert search document "([^"]+)" via DTO with title "([^"]+)" and vector "([^"]+)" for (HASH|JSON) documents$/,
  async function (this: ScenarioContext, docId: string, title: string, raw: string, indexType: string) {
    const handle = lastHandle(this);
    const vector = vectorOf(raw);
    if (indexType === RedisIndexType.Hash) {
      await handle.upsertHashDto(
        HashDocumentUpsertDto.validate({ docId, fields: { title }, vectorField: 'embedding', vector }),
      );
      return;
    }
    await handle.upsertJsonDto(JsonDocumentUpsertDto.validate({ docId, payload: { title, embedding: vector } }));
  },
);

Then('search index {string} should exist', async function (this: ScenarioContext, indexName: string) {
  assert.ok((await redisOf(this).listSearchIndexes()).includes(indexName));
});

Then('search index {string} should not exist', async function (this: ScenarioContext, indexName: string) {
  assert.ok(!(await redisOf(this).listSearchIndexes()).includes(indexName));
});

Then('document {string} should exist in search index {string}', async function (this: ScenarioContext, docId: string, indexName: string) {
  assert.equal((await handleOf(this, indexName).getDocument(docId))['id'], docId);
});

Then(
  'document {string} in search index {string} should have title {string}',
  async function (this: ScenarioContext, docId: string, indexName: string, title: string) {
    assert.equal((await handleOf(this, indexName).getDocument(docId))['title'], title);
  },
);

Then('document {string} should not exist in search index {string}', async function (this: ScenarioContext, docId: string, indexName: string) {
  assert.equal((await handleOf(this, indexName).getDocument(docId))['title'], undefined);
});

Then('search index {string} should have field {string}', async function (this: ScenarioContext, indexName: string, field: string) {
  const info = await handleOf(this, indexName).info();
  const names = (info['attributes'] as unknown[][]).map((attribute) => attribute[attribute.indexOf('attribute') + 1]);
  assert.ok(names.includes(field), `expected ${field} in ${names.join(', ')}`);
});

When('I build the search DTO {string} with the value {string}', function (this: ScenarioContext, kind: string, value: string) {
  const builders: Record<string, () => unknown> = {
    vector_field: () => KnnQueryDto.validate({ vector: [1], vectorField: value }),
    score_field: () => KnnQueryDto.validate({ vector: [1], scoreField: value }),
    return_field: () => SearchQueryDto.validate({ returnFields: [value] }),
    group_by: () => AggregationDto.validate({ groupBy: [value] }),
    sort_direction: () => AggregationDto.validate({ sortDirection: value }),
    reduce_function: () => AggregationDto.validate({ reduceFunction: value }),
  };
  const build = builders[kind];
  assert.ok(build, `unknown DTO kind ${kind}`);
  try {
    build();
    this.store('dto-outcome', 'accepted');
  } catch (error) {
    assert.ok(error instanceof InvalidArgumentError);
    this.store('dto-outcome', 'rejected');
  }
});

Then('the DTO outcome should be {string}', function (this: ScenarioContext, outcome: string) {
  assert.equal(this.require<string>('dto-outcome'), outcome);
});

When('I build a search aggregation with the unsupported reducer {string}', function (this: ScenarioContext, reducer: string) {
  try {
    AggregationDto.validate({ reduceFunction: reducer });
  } catch (error) {
    this.store('error', error);
  }
});

Then('the search aggregation is rejected', function (this: ScenarioContext) {
  assert.ok(this.require<unknown>('error') instanceof InvalidArgumentError);
});

When('I alias a search index and collect the top values for one group', async function (this: ScenarioContext) {
  const token = `collect-${process.pid}-${Date.now()}`;
  const prefix = `{${token}}:doc:`;
  const handle = handleOf(this, token);
  const schema = IndexSchemaDto.validate({
    fields: [
      { fieldType: 'tag', name: 'kind' },
      { fieldType: 'text', name: 'value' },
      { fieldType: 'numeric', name: 'rank' },
    ],
  });
  const values = ['article', 'audiobook', 'video'];
  for (const [rank, value] of values.entries()) {
    await handle.upsertHash(`${prefix}${rank}`, { kind: 'book', value, rank });
  }
  await handle.createIndex(schema, prefix);
  this.onCleanup(async () => {
    await handle.dropIndex(true);
  });
  await eventually(async () => {
    const info = await handle.info();
    return Number(info['num_docs']) === values.length && Number(info['indexing']) === 0 ? true : undefined;
  });
  const alias = `alias-${token}`;
  await handle.addAlias(alias);
  const result = await handle.aggregate(
    AggregationDto.validate({
      groupBy: ['kind'],
      reduceField: 'entries',
      reduceFunction: 'COLLECT',
      collectFields: ['value', 'rank'],
      collectSortBy: 'rank',
      collectSortDirection: 'DESC',
      collectLimit: [0, 2],
    }),
  );
  this.store('collect-outcome', { alias, aliases: await handle.listAliases(), result });
});

Then('Redis lists the alias and returns the top values', function (this: ScenarioContext) {
  const { alias, aliases, result } = this.require<CollectOutcome>('collect-outcome');
  assert.ok(aliases.includes(alias));
  assert.equal(result.total, 1);
  const entries = result.rows[0]?.['entries'] as { value: string; rank: string }[];
  assert.deepEqual(
    entries.map((entry) => [entry.value, Number(entry.rank)]),
    [['video', 2], ['audiobook', 1]],
  );
});
