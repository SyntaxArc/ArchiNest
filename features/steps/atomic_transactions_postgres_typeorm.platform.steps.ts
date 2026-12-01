import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { TypeOrmAdapter, TypeOrmModule, TypeOrmService, createCliDataSource, createTypeOrmService, hasPendingMigrations, revertLastMigration, runMigrations } from '@archinest/postgres-typeorm';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import type { MigrationInterface, QueryRunner } from 'typeorm';
import { BddAccount, BddPost } from '../support/postgres-typeorm-entities.js';
import { typeOrmConfig } from '../support/postgres-typeorm-app.js';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';
import { typeorm } from './atomic_transactions_postgres_typeorm.steps.js';

class CreateWidgets1700000000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query('CREATE TABLE "bdd_widgets" ("id" serial PRIMARY KEY)');
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE "bdd_widgets"');
  }
}

const MIGRATIONS_TABLE = 'bdd_migrations';

When('the health check runs with the key {string}', async function (this: ScenarioContext, key: string) {
  this.store('health', await typeorm(this).db.check(key));
});

When('the health check runs against a destroyed data source', async function (this: ScenarioContext) {
  const { config } = typeorm(this);
  const closing = new DataSource({
    type: 'postgres',
    host: config.HOST,
    port: config.PORT,
    username: config.USERNAME,
    password: config.PASSWORD,
    database: config.DATABASE,
  });
  await closing.initialize();
  const broken = new TypeOrmAdapter({} as never, new TypeOrmService(closing));
  assert.equal((await broken.check('db'))['db']?.status, 'up');
  await closing.destroy();
  this.store('health', await broken.check('db', 1000));
});

When('the widgets migration is run and reverted through a command line data source', async function (this: ScenarioContext) {
  const { db } = typeorm(this);
  this.onCleanup(async () => {
    await db.execute('DROP TABLE IF EXISTS "bdd_widgets"');
    await db.execute(`DROP TABLE IF EXISTS "${MIGRATIONS_TABLE}"`);
  });
  const config = await typeOrmConfig({ MIGRATIONS_RUN: true });
  const cli = createCliDataSource({ config, migrations: [CreateWidgets1700000000000], overrides: { migrationsTableName: MIGRATIONS_TABLE } });
  const pendingBefore = await hasPendingMigrations(cli);
  const applied = await runMigrations(cli);
  const pendingAfter = await hasPendingMigrations(cli);
  const tableAfterRun = await db.execute<{ name: string | null }[]>(`SELECT to_regclass('bdd_widgets')::text AS name`);
  await revertLastMigration(cli);
  const tableAfterRevert = await db.execute<{ name: string | null }[]>(`SELECT to_regclass('bdd_widgets')::text AS name`);
  this.store('migration', { synchronize: cli.options.synchronize, pendingBefore, applied, pendingAfter, tableAfterRun, tableAfterRevert });
});

When('a module is built from raw data source options with a count threshold of {int}', async function (this: ScenarioContext, threshold: number) {
  const { config } = typeorm(this);
  @Module({
    imports: [
      TypeOrmModule.forRoot({
        dataSource: {
          type: 'postgres',
          host: config.HOST,
          port: config.PORT,
          username: config.USERNAME,
          password: config.PASSWORD,
          database: config.DATABASE,
          entities: [BddAccount, BddPost],
          extra: { max: 2 },
        },
        countThreshold: threshold,
      }),
    ],
  })
  class RawModule {}

  const raw = await NestFactory.createApplicationContext(RawModule, { logger: false, abortOnError: false });
  this.onCleanup(async () => {
    await raw.close();
  });
  assert.equal((await raw.get(TypeOrmAdapter).search(BddAccount)).totalCount, 0);
  this.store('raw-threshold', raw.get(TypeOrmService).settings.countThreshold);
});

When('a connection is opened with TLS mode {string}', async function (this: ScenarioContext, mode: string) {
  const config = await typeOrmConfig({ SSL_MODE: mode as 'disable' | 'require', SYNCHRONIZE: false });
  const attempted = await captureError(async () => {
    const service = await createTypeOrmService({ config });
    await service.onApplicationShutdown();
  });
  this.store('connection-error', attempted);
});

Then('the health result should be up under the key {string}', function (this: ScenarioContext, key: string) {
  const result = this.require<Record<string, { status: string; latencyMs?: number }>>('health');
  assert.deepEqual(Object.keys(result), [key]);
  assert.equal(result[key]?.status, 'up');
  assert.ok((result[key]?.latencyMs ?? -1) >= 0);
});

Then('the health result should be down with code {string}', function (this: ScenarioContext, code: string) {
  const result = this.require<Record<string, { status: string; code?: string; message?: string }>>('health');
  assert.equal(result['db']?.status, 'down');
  assert.equal(result['db']?.code, code);
  assert.equal(result['db']?.message, 'Database is unreachable');
});

Then('the migration run should have reported pending work, applied it and left nothing pending', function (this: ScenarioContext) {
  const migration = this.require<{ synchronize: unknown; pendingBefore: boolean; applied: string[]; pendingAfter: boolean; tableAfterRun: { name: string | null }[] }>('migration');
  assert.equal(migration.synchronize, false);
  assert.equal(migration.pendingBefore, true);
  assert.deepEqual(migration.applied, ['CreateWidgets1700000000000']);
  assert.equal(migration.pendingAfter, false);
  assert.deepEqual(migration.tableAfterRun, [{ name: 'bdd_widgets' }]);
});

Then('the widgets table should be gone after the revert', function (this: ScenarioContext) {
  assert.deepEqual(this.require<{ tableAfterRevert: unknown }>('migration').tableAfterRevert, [{ name: null }]);
});

Then('the service should report the count threshold {int}', function (this: ScenarioContext, threshold: number) {
  assert.equal(this.require<number>('raw-threshold'), threshold);
});

Then('the connection should be {word}', function (this: ScenarioContext, outcome: string) {
  const error = this.get('connection-error');
  if (outcome === 'accepted') assert.equal(error, undefined);
  else assert.ok(error instanceof Error);
});
