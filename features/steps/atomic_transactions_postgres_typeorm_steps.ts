import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { AtomicRunner } from '@archinest/core';
import { TypeOrmAdapter, TypeOrmAdapterPort, TypeOrmService } from '@archinest/postgres-typeorm';
import { DataSource } from 'typeorm';
import { typeOrmDriver } from '../postgres_driver.js';
import { bootTypeOrmHarness } from '../postgres_typeorm_app.js';
import type { TypeOrmBootOptions, TypeOrmHarness } from '../postgres_typeorm_app.js';
import { BddAccount } from '../postgres_typeorm_entities.js';
import { captureError, uniqueName } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

export async function startTypeOrm(world: ScenarioContext, boot: TypeOrmBootOptions = {}): Promise<TypeOrmHarness> {
  const harness = await bootTypeOrmHarness(boot);
  world.store('typeorm', harness);
  world.store('driver', typeOrmDriver(harness));
  world.onCleanup(async () => {
    await harness.app.close();
  });
  return harness;
}

export function typeorm(world: ScenarioContext): TypeOrmHarness {
  return world.require<TypeOrmHarness>('typeorm');
}

Given('the TypeORM application database is initialized', async function (this: ScenarioContext) {
  await startTypeOrm(this);
});

Given('the TypeORM application database is initialized through {word}', async function (this: ScenarioContext, style: string) {
  await startTypeOrm(this, { style: style as 'forRoot' | 'forRootAsync' });
});

Given(
  'the TypeORM application database is initialized with application name {string} and statement timeout {int} milliseconds',
  async function (this: ScenarioContext, applicationName: string, timeout: number) {
    await startTypeOrm(this, { settings: { APPLICATION_NAME: applicationName, STATEMENT_TIMEOUT_MS: timeout } });
  },
);

When('a duplicate account is saved through the raw repository within an atomic transaction', async function (this: ScenarioContext) {
  const address = `${uniqueName('raw')}@bdd.test`;
  this.store('error', await captureError(() => typeorm(this).unitOfWork.duplicateThroughRepository(address)));
});

Then('the error should keep the driver error as its cause', function (this: ScenarioContext) {
  assert.notEqual((this.require<Error>('error')).cause, undefined);
});

Then('the account update time should have moved', async function (this: ScenarioContext) {
  const before = this.require<BddAccount>('account');
  const after = await typeorm(this).db.getByUuid(BddAccount, before.uuid);
  assert.ok((after?.updatedAt.getTime() ?? 0) >= before.updatedAt.getTime());
});

Then('the data source, service, adapter, port and runner should be exposed', function (this: ScenarioContext) {
  const harness = typeorm(this);
  assert.equal(harness.dataSource.isInitialized, true);
  assert.equal(harness.app.get(TypeOrmService).dataSource, harness.dataSource);
  assert.equal(harness.app.get(TypeOrmAdapterPort), harness.db);
  assert.equal(harness.app.get(TypeOrmAdapter), harness.db);
  assert.equal(harness.app.get(AtomicRunner), harness.runner);
  assert.equal(harness.db.dataSource, harness.dataSource);
  assert.equal(harness.app.get(DataSource), harness.dataSource);
});

Then(
  'the connection should report application name {string} and statement timeout {string}',
  async function (this: ScenarioContext, applicationName: string, timeout: string) {
    const rows = await typeorm(this).db.execute<{ application_name: string; statement_timeout: string }[]>(
      "SELECT current_setting('application_name') AS application_name, current_setting('statement_timeout') AS statement_timeout",
    );
    assert.deepEqual(rows[0], { application_name: applicationName, statement_timeout: timeout });
  },
);

Given(
  'the TypeORM application database is initialized with {word} set to {word}',
  async function (this: ScenarioContext, field: string, value: string) {
    const settings = { [field]: field.endsWith('_MS') ? Number(value) : value };
    await startTypeOrm(this, { settings });
  },
);

Then('the connection setting {string} should be {string}', async function (this: ScenarioContext, setting: string, expected: string) {
  const rows = await typeorm(this).db.execute<{ value: string }[]>('SELECT current_setting($1) AS value', [setting]);
  assert.equal(rows[0]?.value, expected);
});
