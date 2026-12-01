import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import { matchesFilter, searchInMemory } from '@archinest/core';
import type { Filter, SearchQuery, SearchResult, Sort } from '@archinest/core';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

type Row = Record<string, unknown>;

function cell(name: string, text: string): unknown {
  if (text === 'null') return null;
  if (name === 'joined') return new Date(text);
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : text;
}

function rows(world: ScenarioContext): Row[] {
  return world.require<Row[]>('search-rows');
}

function parseValue(text: string): unknown {
  return JSON.parse(text) as unknown;
}

function parseSorts(text: string): Sort[] {
  return text.split(',').map((part) => {
    const [column, order] = part.trim().split(/\s+/);
    return { column: column as string, order: order as Sort['order'] };
  });
}

async function search(world: ScenarioContext, query: SearchQuery, maxItems?: number): Promise<void> {
  world.store('search-result', undefined);
  const error = await captureError(() => {
    const options = maxItems === undefined ? {} : { maxItems };
    world.store('search-result', searchInMemory(rows(world), query, options));
  });
  world.store('error', error);
}

Given('the in-memory rows:', function (this: ScenarioContext, table: DataTable) {
  const parsed = table.hashes().map((row) => Object.fromEntries(Object.entries(row).map(([name, text]) => [name, cell(name, text)])));
  this.store('search-rows', parsed);
  this.store('search-original', parsed.map((row) => row['name']));
});

When(
  /^the rows are searched with the filter "([^"]+)" "([^"]+)" (.+?)(?: on page (\d+) of size (\d+))?$/,
  async function (this: ScenarioContext, field: string, operation: string, value: string, page?: string, size?: string) {
    const filter = { field, operation, value: parseValue(value) } as Filter;
    const query: SearchQuery = { filters: [filter] };
    if (typeof page === 'number' && typeof size === 'number') query.pagination = { page, pageSize: size };
    await search(this, query);
  },
);

When(
  'the rows are searched with the date filter {string} {string} {string}',
  async function (this: ScenarioContext, field: string, operation: string, date: string) {
    await search(this, { filters: [{ field, operation, value: new Date(date) } as Filter] });
  },
);

When('the rows are searched with the filters:', async function (this: ScenarioContext, table: DataTable) {
  const filters = table.hashes().map((row) => ({ field: row['field'], operation: row['operation'], value: parseValue(row['value'] as string) }));
  await search(this, { filters: filters as Filter[] });
});

When(
  /^the rows are searched sorted by ([A-Za-z, ]+?)(?: on page (\d+) of size (\d+)(?: limited to (\d+) items)?)?$/,
  async function (this: ScenarioContext, sorts: string, page?: number | null, size?: number | null, limit?: number | null) {
    const query: SearchQuery = { sort: parseSorts(sorts) };
    if (typeof page === 'number' && typeof size === 'number') query.pagination = { page, pageSize: size };
    await search(this, query, typeof limit === 'number' ? limit : undefined);
  },
);

When('the rows are searched without a query', async function (this: ScenarioContext) {
  this.store('error', await captureError(() => this.store('search-result', searchInMemory(rows(this)))));
});

When(
  'the rows are searched through matchesFilter with the filter {string} {string} {string}',
  function (this: ScenarioContext, field: string, operation: string, value: string) {
    const row = rows(this)[0] as Row;
    this.store('row-matches', matchesFilter(row, { field, operation, value } as Filter));
  },
);

When(
  'the row at rank {int} is matched against the filter {string} {string} {string}',
  function (this: ScenarioContext, rank: number, field: string, operation: string, value: string) {
    const row = rows(this).find((candidate) => candidate['rank'] === rank) as Row;
    this.store('row-matches', matchesFilter(row, { field, operation, value } as Filter));
  },
);

Then('the matching names are {string}', function (this: ScenarioContext, names: string) {
  const result = this.require<SearchResult<Row>>('search-result');
  assert.equal(result.items.map((row) => row['name']).join(','), names);
});

Then('the total count is {int}', function (this: ScenarioContext, count: number) {
  assert.equal(this.require<SearchResult<Row>>('search-result').totalCount, count);
});

Then('the total count is not estimated', function (this: ScenarioContext) {
  assert.equal(this.require<SearchResult<Row>>('search-result').totalCountEstimated, false);
});

Then('the input rows are still in their original order', function (this: ScenarioContext) {
  assert.deepEqual(
    rows(this).map((row) => row['name']),
    this.require<unknown[]>('search-original'),
  );
});

Then('the row matches', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('row-matches'), true);
});

Then('the row does not match', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('row-matches'), false);
});
