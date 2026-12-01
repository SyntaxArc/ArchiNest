import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { FilterOperationType, SearchInputDto, SortOrderType } from '@archinest/core';
import type { Filter, SearchQuery, SearchResult } from '@archinest/core';
import { numberedRows, prismaSearchTarget, typeOrmSearchTarget } from '../support/postgres-search.js';
import type { SearchRow, SearchSettings, SearchTarget, SeedRow } from '../support/postgres-search.js';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';
import { startPrisma } from './atomic_transactions_postgres_prisma.steps.js';
import { startTypeOrm } from './atomic_transactions_postgres_typeorm.steps.js';

export function target(world: ScenarioContext): SearchTarget {
  return world.require<SearchTarget>('search-target');
}

export function lastResult(world: ScenarioContext): SearchResult<SearchRow> {
  return world.require<SearchResult<SearchRow>>('search-result');
}

async function startTarget(world: ScenarioContext, driver: string, countThreshold?: number): Promise<void> {
  if (driver === 'prisma') {
    world.store('search-target', prismaSearchTarget(await startPrisma(world, 'forRoot')));
    return;
  }
  assert.equal(driver, 'typeorm', `unknown driver ${driver}`);
  const harness = await startTypeOrm(world, countThreshold === undefined ? {} : { countThreshold });
  world.store('search-target', typeOrmSearchTarget(harness));
  world.store('typeorm-harness', harness);
}

export function operationOf(word: string): FilterOperationType {
  const operation = word.toLowerCase().replaceAll('_', '-') as FilterOperationType;
  assert.ok(Object.values(FilterOperationType).includes(operation), `unknown operation ${word}`);
  return operation;
}

export async function runSearch(world: ScenarioContext, query: SearchQuery, settings?: SearchSettings): Promise<void> {
  world.store('search-result', undefined);
  const search = target(world);
  const outcome = await captureError(async () => {
    world.store('search-result', await search.search(query, settings));
  });
  world.store('error', outcome);
}

function prefixQuery(world: ScenarioContext, page: number, pageSize: number, prefix: string): SearchQuery {
  const filter: Filter = { field: target(world).field('description'), operation: FilterOperationType.StartsWith, value: prefix };
  return { filters: [filter], sort: [{ column: target(world).field('rank') }], pagination: { page, pageSize } };
}

function csv(text: string): string[] {
  return text.split(',');
}

Given('the {word} search database is initialized', async function (this: ScenarioContext, driver: string) {
  await startTarget(this, driver);
});

Given(
  'the typeorm search database is initialized with a count threshold of {int}',
  async function (this: ScenarioContext, threshold: number) {
    await startTarget(this, 'typeorm', threshold);
  },
);

Given('{int} searchable entities exist with description prefix {string}', async function (this: ScenarioContext, count: number, prefix: string) {
  await target(this).seed(numberedRows(count, prefix));
});

Given('entities exist with these descriptions: {}', async function (this: ScenarioContext, descriptions: string) {
  const rows: SeedRow[] = csv(descriptions).map((description, rank) => ({ description: description === 'NULL' ? null : description, rank }));
  await target(this).seed(rows);
});

Given('the table statistics are refreshed', async function (this: ScenarioContext) {
  await this.require<{ db: { execute(sql: string): Promise<unknown> } }>('typeorm').db.execute('ANALYZE "bdd_accounts"');
  target(this).resetCountQueries();
});

When(
  'I search page {int} of size {int} for entities with description prefix {string}',
  async function (this: ScenarioContext, page: number, pageSize: number, prefix: string) {
    await runSearch(this, prefixQuery(this, page, pageSize, prefix));
  },
);

When(
  'I search page {int} of size {int} for entities with description prefix {string} and count threshold {int}',
  async function (this: ScenarioContext, page: number, pageSize: number, prefix: string, threshold: number) {
    await runSearch(this, prefixQuery(this, page, pageSize, prefix), { countThreshold: threshold });
  },
);

When('I filter the descriptions with {word} and value {string}', async function (this: ScenarioContext, operation: string, value: string) {
  const parsed = operationOf(operation);
  const listed = parsed === FilterOperationType.InList || parsed === FilterOperationType.NotInList;
  const filter: Filter = { field: target(this).field('description'), operation: parsed, value: listed ? csv(value) : value };
  await runSearch(this, { filters: [filter] });
});

When('I filter the descriptions with EQUAL and a null value', async function (this: ScenarioContext) {
  const filter: Filter = { field: target(this).field('description'), operation: FilterOperationType.Equal, value: null };
  await runSearch(this, { filters: [filter] });
});

When('I sort the descriptions {word}', async function (this: ScenarioContext, order: string) {
  await runSearch(this, { sort: [{ column: target(this).field('description'), order: order as SortOrderType }] });
});

When('I sort by description ascending and then rank descending', async function (this: ScenarioContext) {
  await runSearch(this, {
    sort: [
      { column: target(this).field('description'), order: SortOrderType.Ascending },
      { column: target(this).field('rank'), order: SortOrderType.Descending },
    ],
  });
});

When('I search ranks below {int} sorted descending on page {int} of size {int}', async function (this: ScenarioContext, limit: number, page: number, pageSize: number) {
  await runSearch(this, {
    filters: [{ field: target(this).field('rank'), operation: FilterOperationType.LessThan, value: limit }],
    sort: [{ column: target(this).field('rank'), order: SortOrderType.Descending }],
    pagination: { page, pageSize },
  });
});

When('I read {int} pages of size {int} without a sort', async function (this: ScenarioContext, pages: number, pageSize: number) {
  const collected: string[][] = [];
  for (let page = 1; page <= pages; page += 1) {
    const result = await target(this).search({ pagination: { page, pageSize } });
    collected.push(result.items.map((row) => row.uuid));
  }
  this.store('pages', collected);
});

When('I run a search with {}', async function (this: ScenarioContext, problem: string) {
  const field = target(this).field('rank');
  const queries: Record<string, [SearchQuery, SearchSettings?]> = {
    'an unknown field': [{ filters: [{ field: 'nope', operation: FilterOperationType.Equal, value: 1 }] }],
    'an unknown sort': [{ sort: [{ column: 'nope' }] }],
    'page zero': [{ pagination: { page: 0, pageSize: 10 } }],
    'a deep page': [{ pagination: { page: 101, pageSize: 100 } }],
    'a list filter without a list': [{ filters: [{ field, operation: FilterOperationType.InList, value: 1 }] }],
  };
  const chosen = queries[problem];
  assert.ok(chosen, `unknown problem ${problem}`);
  await runSearch(this, chosen[0], chosen[1]);
});

function dtoQuery(world: ScenarioContext, page: string, pageSize: string): SearchInputDto {
  return SearchInputDto.validate({
    filters: [{ field: target(world).field('description'), operation: FilterOperationType.StartsWith, value: 'dto' }],
    sort: [{ column: target(world).field('rank'), order: SortOrderType.Ascending }],
    pagination: { page, pageSize },
  });
}

When('the search input DTO with page {string} and page size {string} is validated and searched', async function (this: ScenarioContext, page: string, pageSize: string) {
  await runSearch(this, dtoQuery(this, page, pageSize));
});

When('the search input DTO with page {string} and page size {string} is validated', function (this: ScenarioContext, page: string, pageSize: string) {
  let failure: unknown;
  try {
    dtoQuery(this, page, pageSize);
  } catch (error) {
    failure = error;
  }
  this.store('error', failure);
});

Then('the search should return {int} rows and a total of {int}', function (this: ScenarioContext, rows: number, total: number) {
  assert.equal(this.get('error'), undefined);
  assert.equal(lastResult(this).items.length, rows);
  assert.equal(lastResult(this).totalCount, total);
});

Then('the search should return {int} rows and a total of at least {int}', function (this: ScenarioContext, rows: number, total: number) {
  assert.equal(this.get('error'), undefined);
  assert.equal(lastResult(this).items.length, rows);
  assert.ok(lastResult(this).totalCount >= total, `total ${lastResult(this).totalCount} is below ${total}`);
});

Then('the total should be exact', function (this: ScenarioContext) {
  assert.equal(lastResult(this).totalCountEstimated, false);
});

Then('the total should be estimated', function (this: ScenarioContext) {
  assert.equal(lastResult(this).totalCountEstimated, true);
});

Then('{int} COUNT queries should have run', function (this: ScenarioContext, count: number) {
  assert.equal(target(this).countQueries(), count);
});

Then('the filter should match {int} entities', function (this: ScenarioContext, count: number) {
  assert.equal(this.get('error'), undefined);
  assert.equal(lastResult(this).totalCount, count);
  assert.equal(lastResult(this).items.length, count);
});

Then('the sorted descriptions should be {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(lastResult(this).items.map((row) => row.description), csv(expected));
});

Then('the sorted ranks should be {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(lastResult(this).items.map((row) => row.rank), csv(expected).map(Number));
});

Then('the ranks should be {string} with a total of {int}', function (this: ScenarioContext, expected: string, total: number) {
  assert.deepEqual(lastResult(this).items.map((row) => row.rank), csv(expected).map(Number));
  assert.equal(lastResult(this).totalCount, total);
  assert.equal(lastResult(this).totalCountEstimated, false);
});

Then('the pages should be disjoint and ordered by uuid', function (this: ScenarioContext) {
  const uuids = this.require<string[][]>('pages').flat();
  assert.equal(uuids.length, 25);
  assert.equal(new Set(uuids).size, 25);
  assert.deepEqual(uuids, [...uuids].sort());
});
