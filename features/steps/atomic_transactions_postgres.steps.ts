import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type { AccountView, PostgresDriver } from '../support/postgres-driver.js';
import { captureError, uniqueName } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

export function driver(world: ScenarioContext): PostgresDriver {
  return world.require<PostgresDriver>('driver');
}

function email(world: ScenarioContext, label: string): string {
  const address = `${uniqueName(label)}@bdd.test`;
  world.store(`email:${label}`, address);
  return address;
}

async function attempt(world: ScenarioContext, action: () => Promise<unknown>): Promise<void> {
  world.store('error', await captureError(action));
}

Given('an account exists in the database with rank {int}', async function (this: ScenarioContext, rank: number) {
  this.store('account', await driver(this).addAccount(email(this, 'existing'), rank));
});

When('a new account is created in an atomic transaction', async function (this: ScenarioContext) {
  this.store('account', await driver(this).unitOfWork.createAccount(email(this, 'created')));
});

When('a new account creation fails within an atomic transaction', async function (this: ScenarioContext) {
  await attempt(this, () => driver(this).unitOfWork.createAndFail(email(this, 'failing')));
});

When('nested atomic transactions are executed and the inner one fails', async function (this: ScenarioContext) {
  await attempt(this, () => driver(this).unitOfWork.nestedFailure());
});

When('nested atomic transactions are executed successfully', async function (this: ScenarioContext) {
  this.store('outer-in-transaction', await driver(this).unitOfWork.addTwo(false));
});

When('the transaction ids of an outer and a nested atomic call are read', async function (this: ScenarioContext) {
  this.store('transaction-ids', await driver(this).unitOfWork.transactionIds());
});

When('the transaction ids of an outer and a requires-new atomic call are read', async function (this: ScenarioContext) {
  this.store('transaction-ids', await driver(this).unitOfWork.transactionIdsWithIndependent());
});

When('an outer transaction with a requires-new inner call fails', async function (this: ScenarioContext) {
  await attempt(this, () => driver(this).unitOfWork.outerWithIndependent());
});

When('nested atomic transactions run with savepoints and one inner fails', async function (this: ScenarioContext) {
  await attempt(this, () => driver(this).unitOfWork.outerWithSavepoint());
});

When('multilevel savepoint transactions are executed', async function (this: ScenarioContext) {
  await attempt(this, () => driver(this).unitOfWork.multilevel());
});

When('a savepoint wraps a nested default atomic failure', async function (this: ScenarioContext) {
  await attempt(this, () => driver(this).unitOfWork.outerAroundMixedModes());
});

When('a mandatory atomic call is made without a transaction', async function (this: ScenarioContext) {
  await attempt(this, () => driver(this).unitOfWork.needsTransaction());
});

When('a never atomic call is made inside a transaction', async function (this: ScenarioContext) {
  await attempt(this, () => driver(this).unitOfWork.callForbidden());
});

When('the account is updated to rank {int} within an atomic transaction', async function (this: ScenarioContext, rank: number) {
  await driver(this).unitOfWork.updateRank(this.require<AccountView>('account').uuid, rank);
});

When('an account with {int} posts is created in an atomic transaction', async function (this: ScenarioContext, count: number) {
  const titles = Array.from({ length: count }, (_, index) => `post-${index}`);
  this.store('account', await driver(this).unitOfWork.createWithPosts(email(this, 'author'), titles));
});

When('different types of entities are created in an atomic transaction', async function (this: ScenarioContext) {
  await attempt(this, () => driver(this).unitOfWork.createMixed());
});

When('a duplicate account is created within an atomic transaction', async function (this: ScenarioContext) {
  await attempt(this, () => driver(this).unitOfWork.duplicate(email(this, 'duplicate')));
});

When('a post for a missing author is created within an atomic transaction', async function (this: ScenarioContext) {
  await attempt(this, () => driver(this).unitOfWork.orphanPost());
});

When('operations are performed across multiple atomic blocks', async function (this: ScenarioContext) {
  const { unitOfWork } = driver(this);
  await unitOfWork.createAccount('outer@bdd.test');
  this.store('between', unitOfWork.outside());
  await unitOfWork.createAccount('inner@bdd.test');
});

When('a nested atomic block succeeds', async function (this: ScenarioContext) {
  await driver(this).unitOfWork.observeTransaction();
});

Then('the account should be retrievable', async function (this: ScenarioContext) {
  const account = this.require<AccountView>('account');
  assert.equal((await driver(this).findAccount(account.uuid))?.email, account.email);
});

Then('no account should exist in the database', async function (this: ScenarioContext) {
  assert.equal(await driver(this).accountCount(), 0);
});

Then('the database connection should remain usable', async function (this: ScenarioContext) {
  await driver(this).unitOfWork.createAccount(email(this, 'after-rollback'));
  assert.equal(await driver(this).accountCount(), 1);
});

Then('the outer transaction should be rolled back', async function (this: ScenarioContext) {
  assert.equal(this.require<Error>('error').message, 'boom');
  assert.equal(await driver(this).accountCount(), 0);
});

Then('both accounts should be committed', async function (this: ScenarioContext) {
  assert.equal(await driver(this).accountCount(), 2);
});

Then('the outer call should have reported an active transaction', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('outer-in-transaction'), true);
});

Then('the transaction ids should be the same', function (this: ScenarioContext) {
  const [outer, inner] = this.require<[string, string]>('transaction-ids');
  assert.equal(outer, inner);
});

Then('the transaction ids should differ', function (this: ScenarioContext) {
  const [outer, inner] = this.require<[string, string]>('transaction-ids');
  assert.notEqual(outer, inner);
});

Then('only the independent account should exist', async function (this: ScenarioContext) {
  assert.equal(this.require<Error>('error').message, 'outer failed');
  assert.deepEqual(await driver(this).accountEmails(), ['independent@bdd.test']);
});

Then('the savepoint transaction should commit the outer write and discard the failed inner one', async function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
  assert.deepEqual(await driver(this).accountEmails(), ['kept@bdd.test']);
});

Then('the outer transaction should commit the surviving savepoint level', async function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
  assert.deepEqual((await driver(this).accountEmails()).sort(), ['level-one@bdd.test', 'outer@bdd.test']);
});

Then('the mixed-mode transaction should be rolled back', async function (this: ScenarioContext) {
  assert.equal(this.require<Error>('error').message, 'boom');
  assert.equal(await driver(this).accountCount(), 0);
});

Then('the account should have rank {int}', async function (this: ScenarioContext, rank: number) {
  const account = this.require<AccountView>('account');
  assert.equal((await driver(this).findAccount(account.uuid))?.rank, rank);
});

Then('the account and its {int} posts should be retrievable', async function (this: ScenarioContext, count: number) {
  const account = this.require<AccountView>('account');
  assert.equal((await driver(this).findAccount(account.uuid))?.email, account.email);
  assert.equal(await driver(this).postCount(account.uuid), count);
});

Then('all entity types should be retrievable', async function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
  assert.equal(await driver(this).accountCount(), 1);
  assert.equal(await driver(this).totalPostCount(), 1);
  assert.ok((await driver(this).extraEntityCount()) >= 1);
});

Then('no transaction should be reported between the blocks', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('between'), false);
});

Then('the transaction should be reported in both blocks and cleared only after the outermost one', function (this: ScenarioContext) {
  const { unitOfWork } = driver(this);
  assert.deepEqual(unitOfWork.observed, [true, true, true]);
  assert.equal(unitOfWork.outside(), false);
});

Then('no transaction should be reported outside an atomic block', function (this: ScenarioContext) {
  assert.equal(driver(this).inTransaction, false);
});
