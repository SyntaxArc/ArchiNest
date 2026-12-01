import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Then, When } from '@cucumber/cucumber';
import { DatabaseConstraintError, DatabaseIntegrityError } from '@archinest/core';
import { BddAccount, BddPost, account } from '../support/postgres-typeorm-entities.js';
import { captureError, uniqueName } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';
import { typeorm } from './atomic_transactions_postgres_typeorm.steps.js';

function created(world: ScenarioContext): BddAccount[] {
  return world.require<BddAccount[]>('created');
}

When('{int} accounts are created through the adapter', async function (this: ScenarioContext, count: number) {
  const rows = Array.from({ length: count }, (_, index) => account(`${uniqueName(`adapter-${index}`)}@bdd.test`));
  const stored = await typeorm(this).db.bulkCreate(rows);
  this.store('created', stored);
  this.store('account', stored[0]);
});

When('a random UUID is fetched through the adapter', async function (this: ScenarioContext) {
  this.store('fetched', await typeorm(this).db.getByUuid(BddAccount, randomUUID()));
});

When('the malformed UUID {string} is fetched through the adapter', async function (this: ScenarioContext, uuid: string) {
  this.store('error', await captureError(() => typeorm(this).db.getByUuid(BddAccount, uuid)));
});

When('the created accounts are deleted through the adapter by {word}', async function (this: ScenarioContext, method: string) {
  const { db } = typeorm(this);
  const uuids = created(this).map((row) => row.uuid);
  if (method === 'bulk') {
    assert.equal(await db.bulkDelete(BddAccount, uuids), uuids.length);
    return;
  }
  for (const uuid of uuids) assert.equal(await db.delete(BddAccount, uuid), true);
});

When('the created account is soft deleted twice', async function (this: ScenarioContext) {
  const { db } = typeorm(this);
  const uuid = created(this)[0]?.uuid as string;
  this.store('soft-deletes', [await db.softDelete(BddAccount, uuid), await db.softDelete(BddAccount, uuid)]);
});

When('the created account is restored', async function (this: ScenarioContext) {
  assert.equal(await typeorm(this).db.restore(BddAccount, created(this)[0]?.uuid as string), true);
});

When('the immutable field {string} of the account is changed', async function (this: ScenarioContext, field: string) {
  const { db } = typeorm(this);
  const target = this.require<BddAccount>('account');
  this.store('error', await captureError(() => db.update(BddAccount, target.uuid, { [field]: null } as never)));
});

When('a statement on a missing table is run through the adapter', async function (this: ScenarioContext) {
  this.store('error', await captureError(() => typeorm(this).db.execute('SELECT * FROM bdd_missing_table')));
});

When('the account is selected by its email with a parameterised statement', async function (this: ScenarioContext) {
  const target = this.require<BddAccount>('account');
  const rows = await typeorm(this).db.execute<{ rank: number }[]>('SELECT rank FROM "bdd_accounts" WHERE email = $1', [target.email]);
  this.store('selected', rows);
});

When('the constraint failures of the adapter are provoked', async function (this: ScenarioContext) {
  const { db } = typeorm(this);
  const address = `${uniqueName('dup')}@bdd.test`;
  await db.create(account(address));
  const duplicate = await captureError(() => db.create(account(address)));
  const author = await db.create(account(`${uniqueName('author')}@bdd.test`));
  await db.create(Object.assign(new BddPost(), { title: 'kept', author }));
  const restricted = await captureError(() => db.delete(BddAccount, author.uuid));
  const missing = await captureError(() => db.create(Object.assign(new BddAccount(), { email: null })));
  this.store('failures', { duplicate, restricted, missing });
});

Then('every created account should be fetched by UUID through the adapter', async function (this: ScenarioContext) {
  const { db } = typeorm(this);
  for (const row of created(this)) {
    const found = await db.getByUuid(BddAccount, row.uuid);
    assert.ok(found instanceof BddAccount);
    assert.equal(found.email, row.email);
  }
});

Then('no account should be returned', function (this: ScenarioContext) {
  assert.equal(this.require<unknown>('fetched'), null);
});

Then('no created account should be fetched by UUID through the adapter', async function (this: ScenarioContext) {
  for (const row of created(this)) assert.equal(await typeorm(this).db.getByUuid(BddAccount, row.uuid), null);
});

Then('the first soft delete should report success and the second failure', function (this: ScenarioContext) {
  assert.deepEqual(this.require<boolean[]>('soft-deletes'), [true, false]);
});

Then('the account should be hidden but available with deleted rows', async function (this: ScenarioContext) {
  const { db } = typeorm(this);
  const uuid = created(this)[0]?.uuid as string;
  assert.equal(await db.getByUuid(BddAccount, uuid), null);
  assert.equal((await db.getByUuid(BddAccount, uuid, { withDeleted: true }))?.isDeleted, true);
  assert.equal((await db.search(BddAccount)).totalCount, 0);
  assert.equal((await db.search(BddAccount, {}, { withDeleted: true })).totalCount, 1);
});

Then('the account should be visible again', async function (this: ScenarioContext) {
  const found = await typeorm(this).db.getByUuid(BddAccount, created(this)[0]?.uuid as string);
  assert.equal(found?.isDeleted, false);
});

Then('the adapter should remain usable', async function (this: ScenarioContext) {
  assert.deepEqual(await typeorm(this).db.execute('SELECT 1 AS one'), [{ one: 1 }]);
});

Then('the statement should return the rank {int}', function (this: ScenarioContext, rank: number) {
  assert.deepEqual(this.require<unknown>('selected'), [{ rank }]);
});

Then('the duplicate should be a DatabaseConstraintError', function (this: ScenarioContext) {
  assert.ok(this.require<{ duplicate: unknown }>('failures').duplicate instanceof DatabaseConstraintError);
});

Then('the restricted delete should be a DatabaseConstraintError', function (this: ScenarioContext) {
  assert.ok(this.require<{ restricted: unknown }>('failures').restricted instanceof DatabaseConstraintError);
});

Then('the missing value should be a DatabaseIntegrityError', function (this: ScenarioContext) {
  assert.ok(this.require<{ missing: unknown }>('failures').missing instanceof DatabaseIntegrityError);
});
