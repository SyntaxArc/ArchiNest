import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { InvalidArgumentError } from '@archinest/core';
import type { MySQLConfigSection, MySQLSslMode } from '@archinest/core';
import { buildMySQLDataSourceOptions } from '@archinest/mysql';
import { TypeOrmTransactionRunner } from '@archinest/postgres-typeorm';
import { ClsService } from 'nestjs-cls';
import { AsyncLocalStorage } from 'node:async_hooks';
import { DataSource } from 'typeorm';
import type { ScenarioContext } from '../scenario_context.js';
import { mysqlConfig } from '../test_entity_factory.js';
import type { TypeOrmHarness } from '../test_entity_factory.js';
import { account } from '../test_entity.js';
import { captureError, uniqueName } from '../test_helpers.js';

function harness(world: ScenarioContext): TypeOrmHarness {
  return world.require<TypeOrmHarness>('typeorm');
}

function row(world: ScenarioContext, label: string) {
  return account(`${uniqueName(label)}@bdd.test`, 0, null, harness(world).entities);
}

async function connected(world: ScenarioContext, settings: Partial<MySQLConfigSection>): Promise<DataSource> {
  const source = new DataSource(buildMySQLDataSourceOptions({ config: mysqlConfig(settings) }));
  await source.initialize();
  world.onCleanup(async () => {
    await source.destroy();
  });
  return source;
}

When(
  'I connect to mysql through the {word} driver with TLS mode {word}',
  async function (this: ScenarioContext, kind: string, mode: string) {
    assert.equal(kind, 'typeorm', `unknown driver ${kind}`);
    try {
      const source = await connected(this, { SSL_MODE: mode as MySQLSslMode, SSL_CA: '' });
      const rows = (await source.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'")) as { Value: string }[];
      this.store('tls-outcome', rows[0]?.Value ? 'encrypted' : 'unencrypted');
    } catch {
      this.store('tls-outcome', 'rejected');
    }
  },
);

When(
  'I read {word} from a {word} mysql connection configured with {word} {int}',
  async function (this: ScenarioContext, setting: string, kind: string, field: string, value: number) {
    assert.equal(kind, 'typeorm', `unknown driver ${kind}`);
    assert.match(setting, /^[a-z_]+$/);
    const source = await connected(this, { [field]: value });
    const rows = (await source.query(`SELECT @@SESSION.${setting} AS value`)) as { value: string | number }[];
    this.store('session-setting', String(rows[0]?.value));
  },
);

async function limitation(world: ScenarioContext, work: () => Promise<unknown>): Promise<void> {
  world.store('limitation', await captureError(() => harness(world).runner.run(work)));
}

When('nested atomic transactions are attempted on StarRocks', async function (this: ScenarioContext) {
  const { db, runner } = harness(this);
  await limitation(this, async () => {
    await db.create(row(this, 'outer'));
    await runner.run(() => db.create(row(this, 'inner')));
  });
});

When('multiple inserts into the same table are attempted in one StarRocks transaction', async function (this: ScenarioContext) {
  const { db } = harness(this);
  await limitation(this, async () => {
    await db.create(row(this, 'first'));
    await db.create(row(this, 'second'));
  });
});

When('an insert after update on the same table is attempted in one StarRocks transaction', async function (this: ScenarioContext) {
  const { db, entities } = harness(this);
  const seeded = await db.create(row(this, 'seeded'));
  await limitation(this, async () => {
    await db.update(entities.Account, seeded.uuid, { rank: 1 });
    await db.create(row(this, 'after-update'));
  });
});

Then('a StarRocks transaction limitation error should be raised', function (this: ScenarioContext) {
  const error = this.get('limitation');
  assert.ok(error instanceof Error, 'expected StarRocks to reject the transaction');
  assert.match(error.constructor.name, /^Database/);
});

When('a savepoint atomic decorator is requested for StarRocks', async function (this: ScenarioContext) {
  const runner = new TypeOrmTransactionRunner(
    { isTransactionActive: () => false } as never,
    new ClsService(new AsyncLocalStorage()),
    { settings: { dialect: 'starrocks' } } as never,
  );
  this.store('error', await captureError(() => runner.run(() => Promise.resolve(), { propagation: 'nested' })));
});

Then('an invalid argument error should name {string}', function (this: ScenarioContext, argument: string) {
  const error = this.get('error');
  assert.ok(error instanceof InvalidArgumentError);
  assert.ok(error.message.includes(argument), error.message);
});

Then('synchronizing the schema again should need no statement', async function (this: ScenarioContext) {
  const pending = await harness(this).dataSource.driver.createSchemaBuilder().log();
  assert.deepEqual(pending.upQueries.map((query) => query.query), []);
});
