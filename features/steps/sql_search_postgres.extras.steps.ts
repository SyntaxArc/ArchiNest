import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { FilterOperationType } from '@archinest/core';
import { BddAccount, BddPost, account } from '../support/postgres-typeorm-entities.js';
import { uniqueName } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';
import { typeorm } from './atomic_transactions_postgres_typeorm.steps.js';
import { runSearch, target } from './sql_search_postgres.steps.js';

Given('an author with posts titled {string} exists', async function (this: ScenarioContext, titles: string) {
  const { db } = typeorm(this);
  const author = await db.create(account(`${uniqueName('writer')}@bdd.test`));
  await db.bulkCreate(titles.split(',').map((title) => Object.assign(new BddPost(), { title, author })));
  this.store('author', author);
});

When(
  'I search ranks from {int} upwards with the caller where clause for descriptions starting with {string}',
  async function (this: ScenarioContext, rank: number, prefix: string) {
    await runSearch(
      this,
      { filters: [{ field: target(this).field('rank'), operation: FilterOperationType.GreaterThanOrEqual, value: rank }] },
      { where: { nickname: { startsWith: prefix } } },
    );
  },
);

When('I search page {int} of size {int} with a maximum of {int} items', async function (this: ScenarioContext, page: number, pageSize: number, maxItems: number) {
  await runSearch(this, { pagination: { page, pageSize } }, { maxItems });
});

When('I search the posts of that author through a query builder with a page size of {int}', async function (this: ScenarioContext, pageSize: number) {
  const { db } = typeorm(this);
  const author = this.require<BddAccount>('author');
  const qb = db
    .createQueryBuilder(BddPost, 'p')
    .innerJoinAndSelect('p.author', 'a')
    .where('a.uuid = :uuid', { uuid: author.uuid });
  this.store('posts', await db.executeSearchQuery(qb, { sort: [{ column: 'title' }], pagination: { page: 1, pageSize } }, { countThreshold: 100 }));
});

Then('the posts should be {string} with a total of {int}', function (this: ScenarioContext, titles: string, total: number) {
  const result = this.require<{ items: BddPost[]; totalCount: number; totalCountEstimated: boolean }>('posts');
  assert.deepEqual(result.items.map((row) => row.title), titles.split(','));
  assert.equal(result.totalCount, total);
  assert.equal(result.totalCountEstimated, false);
});
