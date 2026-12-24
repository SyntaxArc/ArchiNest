import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  TransactionRunner,
  DatabaseConstraintError,
  DatabaseIntegrityError,
  FilterOperationType,
  PostgresConfigSection,
  SQLiteConfigSection,
  SearchInputDto,
  SortOrderType,
  matchesFilter,
  searchInMemory,
} from '@archinest/core';
import type { Filter, SearchQuery, SearchResult, Sort } from '@archinest/core';
import { buildPostgresUrl } from '@archinest/postgres-prisma';
import { buildSQLiteDataSourceOptions } from '@archinest/sqlite';
import {
  TypeOrmAdapter,
  TypeOrmAdapterPort,
  TypeOrmModule,
  TypeOrmService,
  createCliDataSource,
  hasPendingMigrations,
  revertLastMigration,
  runMigrations,
} from '@archinest/postgres-typeorm';
import { DataSource, QueryFailedError } from 'typeorm';
import type { MigrationInterface, QueryRunner } from 'typeorm';
import { BddAccount, BddPost, account } from '../test_entity.js';
import type { AccountView, BddEntities, PostgresDriver, SearchRow, SearchSettings, SearchTarget, SeedRow } from '../test_entity.js';
import {
  bootPrismaHarness,
  bootTypeOrmHarness,
  numberedRows,
  prismaDriver,
  prismaSearchTarget,
  typeOrmConfig,
  typeOrmDriver,
  typeOrmSearchTarget,
} from '../test_entity_factory.js';
import type { PrismaHarness, PrismaModuleStyle, TypeOrmBootOptions, TypeOrmHarness } from '../test_entity_factory.js';
import { captureError, sleep, uniqueName } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

type Row = Record<string, unknown>;

class CreateWidgets1700000000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query('CREATE TABLE "bdd_widgets" ("id" serial PRIMARY KEY)');
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE "bdd_widgets"');
  }
}

const MIGRATIONS_TABLE = 'bdd_migrations';

async function startPrisma(world: ScenarioContext, style: PrismaModuleStyle): Promise<PrismaHarness> {
  const harness = await bootPrismaHarness(style);
  world.store('prisma', harness);
  world.store('driver', prismaDriver(harness));
  world.store('search-target', prismaSearchTarget(harness));
  world.onCleanup(async () => {
    await harness.app.close();
  });
  return harness;
}

async function startTypeOrm(world: ScenarioContext, boot: TypeOrmBootOptions = {}): Promise<TypeOrmHarness> {
  const harness = await bootTypeOrmHarness(boot);
  world.store('typeorm', harness);
  world.store('driver', typeOrmDriver(harness));
  world.store('search-target', typeOrmSearchTarget(harness));
  world.onCleanup(async () => {
    await harness.app.close();
  });
  return harness;
}

async function startAdapter(world: ScenarioContext, adapterType: string, boot: TypeOrmBootOptions = {}): Promise<void> {
  world.store('adapter-type', adapterType);
  if (adapterType === 'prisma') {
    await startPrisma(world, boot.style ?? 'forRoot');
    return;
  }
  if (adapterType === 'sqlite' || adapterType === 'mysql' || adapterType === 'starrocks') {
    await startTypeOrm(world, { ...boot, dialect: adapterType });
    return;
  }
  assert.equal(adapterType, 'typeorm', `unknown adapter type ${adapterType}`);
  await startTypeOrm(world, boot);
}

function prisma(world: ScenarioContext): PrismaHarness {
  return world.require<PrismaHarness>('prisma');
}

function typeorm(world: ScenarioContext): TypeOrmHarness {
  return world.require<TypeOrmHarness>('typeorm');
}

interface RawAdapter {
  execute(sql: string, parameters?: readonly unknown[]): Promise<unknown>;
  scalars(sql: string, parameters?: readonly unknown[]): Promise<unknown[]>;
}

function rawAdapter(world: ScenarioContext): RawAdapter {
  return world.has('prisma') ? prisma(world).postgres : typeorm(world).db;
}

function accountsOf(world: ScenarioContext): BddEntities['Account'] {
  return typeorm(world).entities.Account;
}

function driver(world: ScenarioContext): PostgresDriver {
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

function created(world: ScenarioContext): BddAccount[] {
  return world.require<BddAccount[]>('created');
}

function target(world: ScenarioContext): SearchTarget {
  return world.require<SearchTarget>('search-target');
}

function lastResult(world: ScenarioContext): SearchResult<SearchRow> {
  return world.require<SearchResult<SearchRow>>('search-result');
}

function operationOf(word: string): FilterOperationType {
  const operation = word.toLowerCase().replaceAll('_', '-') as FilterOperationType;
  assert.ok(Object.values(FilterOperationType).includes(operation), `unknown operation ${word}`);
  return operation;
}

async function runSearch(world: ScenarioContext, query: SearchQuery, settings?: SearchSettings): Promise<void> {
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

Given('the application database is initialized for {word}', async function (this: ScenarioContext, adapterType: string) {
  await startAdapter(this, adapterType);
});

Given(
  'the application database is initialized for {word} through {word}',
  async function (this: ScenarioContext, adapterType: string, style: string) {
    await startAdapter(this, adapterType, { style: style as 'forRoot' | 'forRootAsync' });
  },
);

Given(
  'the application database is initialized for {word} with application name {string} and statement timeout {int} milliseconds',
  async function (this: ScenarioContext, adapterType: string, applicationName: string, timeout: number) {
    await startAdapter(this, adapterType, { settings: { APPLICATION_NAME: applicationName, STATEMENT_TIMEOUT_MS: timeout } });
  },
);

Given('test entities are defined', function (this: ScenarioContext) {
  assert.ok(this.has('driver'), 'the application database is not initialized');
});

Given('an entity exists in the database', async function (this: ScenarioContext) {
  this.store('account', await driver(this).addAccount(email(this, 'existing'), 1));
});

Given('an entity exists in the database with rank {int}', async function (this: ScenarioContext, rank: number) {
  this.store('account', await driver(this).addAccount(email(this, 'existing'), rank));
});

Given('{int} searchable entities exist with description prefix {string}', async function (this: ScenarioContext, count: number, prefix: string) {
  await target(this).seed(numberedRows(count, prefix));
});

Given('entities exist with these descriptions: {}', async function (this: ScenarioContext, descriptions: string) {
  const rows: SeedRow[] = csv(descriptions).map((description, rank) => ({ description: description === 'NULL' ? null : description, rank }));
  await target(this).seed(rows);
});

Given('the table statistics are refreshed', async function (this: ScenarioContext) {
  const { db, dialect } = typeorm(this);
  const quoted = dialect === 'mysql' || dialect === 'starrocks';
  await db.execute(quoted ? 'ANALYZE TABLE `bdd_accounts`' : 'ANALYZE "bdd_accounts"');
  target(this).resetCountQueries();
});

Given('the search count threshold config is {int}', function (this: ScenarioContext, threshold: number) {
  (typeorm(this).service.settings as { countThreshold?: number }).countThreshold = threshold;
});

Given('an author with posts titled {string} exists', async function (this: ScenarioContext, titles: string) {
  const { db } = typeorm(this);
  const author = await db.create(account(`${uniqueName('writer')}@bdd.test`, 0, null, typeorm(this).entities));
  await db.bulkCreate(titles.split(',').map((title) => Object.assign(new (typeorm(this).entities.Post)(), { title, author })));
  this.store('author', author);
});

When('a new entity is created in an atomic transaction', async function (this: ScenarioContext) {
  this.store('account', await driver(this).unitOfWork.createAccount(email(this, 'created')));
});

When('a new entity creation fails within an atomic transaction', async function (this: ScenarioContext) {
  await attempt(this, () => driver(this).unitOfWork.createAndFail(email(this, 'failing')));
});

When('nested atomic transactions are executed', async function (this: ScenarioContext) {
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

When('a nested atomic call fails and the outer call catches the error', async function (this: ScenarioContext) {
  await attempt(this, () => driver(this).unitOfWork.swallowedFailure());
});

Then('the error of the nested call should be raised', function (this: ScenarioContext) {
  assert.equal(this.require<Error>('error').message, 'boom');
});

When('a savepoint option call fails inside an atomic transaction and is caught', async function (this: ScenarioContext) {
  await attempt(this, () => driver(this).unitOfWork.outerWithSavepointOption());
});

When('a serializable atomic call is made inside a transaction', async function (this: ScenarioContext) {
  await attempt(this, () => driver(this).unitOfWork.serializableInside());
});

When('a failing and a succeeding atomic transaction run at the same time', async function (this: ScenarioContext) {
  const { unitOfWork } = driver(this);
  await Promise.allSettled([unitOfWork.createAndFail(email(this, 'failing')), unitOfWork.createAccount(email(this, 'succeeding'))]);
});

Then('only the succeeding entity should be stored', async function (this: ScenarioContext) {
  assert.deepEqual(await driver(this).accountEmails(), [this.require<string>('email:succeeding')]);
});

Given('entities are created one after another with descriptions {}', async function (this: ScenarioContext, descriptions: string) {
  for (const [rank, description] of csv(descriptions).entries()) {
    await delay(1100);
    await target(this).seed([{ description, rank }]);
  }
});

When('I search the descriptions without a sort', async function (this: ScenarioContext) {
  await runSearch(this, {});
});

When('a mandatory atomic call is made without a transaction', async function (this: ScenarioContext) {
  await attempt(this, () => driver(this).unitOfWork.needsTransaction());
});

When('a never atomic call is made inside a transaction', async function (this: ScenarioContext) {
  await attempt(this, () => driver(this).unitOfWork.callForbidden());
});

When('the entity is updated within an atomic transaction', async function (this: ScenarioContext) {
  await driver(this).unitOfWork.updateRank(this.require<AccountView>('account').uuid, 9);
});

When('an entity with relationships is created in an atomic transaction', async function (this: ScenarioContext) {
  const titles = Array.from({ length: 3 }, (_, index) => `post-${index}`);
  this.store('account', await driver(this).unitOfWork.createWithPosts(email(this, 'author'), titles));
});

When('different types of entities are created in an atomic transaction', async function (this: ScenarioContext) {
  await attempt(this, () => driver(this).unitOfWork.createMixed());
});

async function simulatedFailures(world: ScenarioContext): Promise<void> {
  const { db, runner, entities } = typeorm(world);
  const insert = () => db.create(account(email(world, 'simulated'), 0, null, entities));
  const failure = new Error('Normal exception test');
  const logic = await captureError(() =>
    runner.run(async () => {
      await insert();
      throw failure;
    }),
  );
  assert.equal(logic, failure);
  const deadlock = Object.assign(new Error('database is locked'), { code: 'ER_LOCK_DEADLOCK' });
  await attempt(world, () =>
    runner.run(async () => {
      await insert();
      throw new QueryFailedError('SELECT 1', [], deadlock);
    }),
  );
}

When('an error is triggered within an atomic transaction', async function (this: ScenarioContext) {
  if (this.get('adapter-type') === 'starrocks') {
    await simulatedFailures(this);
    return;
  }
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

When('a nested atomic block succeeds on {word}', async function (this: ScenarioContext, adapterType: string) {
  assert.equal(this.require<string>('adapter-type'), adapterType);
  await driver(this).unitOfWork.observeTransaction();
});

When('the runner executes a duplicate insert', async function (this: ScenarioContext) {
  const { runner, repository } = prisma(this);
  const existing = this.require<{ email: string }>('account');
  this.store('error', await captureError(() => runner.run(() => repository.addAccount(existing.email, 2))));
});

When('a missing entity is updated through the runner', async function (this: ScenarioContext) {
  const { runner, repository } = prisma(this);
  this.store(
    'error',
    await captureError(() =>
      runner.run(() => repository.client.account.update({ where: { uuid: 'missing' }, data: { rank: 1 } })),
    ),
  );
});

When('an invalid cast is run through the runner', async function (this: ScenarioContext) {
  const { runner, repository } = prisma(this);
  this.store('error', await captureError(() => runner.run(() => repository.client.$queryRawUnsafe(`SELECT 'abc'::int`))));
});

When('the runner executes work that throws a plain error', async function (this: ScenarioContext) {
  const { runner } = prisma(this);
  this.store(
    'error',
    await captureError(() =>
      runner.run(() => {
        throw new Error('plain failure');
      }),
    ),
  );
});

When(
  'the Postgres url is built for user {string} with password {string} on database {string}',
  function (this: ScenarioContext, user: string, password: string, database: string) {
    const section = Object.assign(new PostgresConfigSection(), {
      HOST: 'db.local',
      USERNAME: user,
      PASSWORD: password,
      DATABASE: database,
    });
    this.store('postgres-url', buildPostgresUrl(section));
  },
);

When('a duplicate entity is saved through the raw repository within an atomic transaction', async function (this: ScenarioContext) {
  const address = `${uniqueName('raw')}@bdd.test`;
  this.store('error', await captureError(() => typeorm(this).unitOfWork.duplicateThroughRepository(address)));
});

When('{int} entities are created through the adapter', async function (this: ScenarioContext, count: number) {
  const rows = Array.from({ length: count }, (_, index) => account(`${uniqueName(`adapter-${index}`)}@bdd.test`, 0, null, typeorm(this).entities));
  const stored = await typeorm(this).db.bulkCreate(rows);
  this.store('created', stored);
  this.store('account', stored[0]);
});

When('a random UUID is fetched through the adapter', async function (this: ScenarioContext) {
  this.store('fetched', await typeorm(this).db.getByUuid(accountsOf(this), randomUUID()));
});

When('the malformed UUID {string} is fetched through the adapter', async function (this: ScenarioContext, uuid: string) {
  this.store('error', await captureError(() => typeorm(this).db.getByUuid(accountsOf(this), uuid)));
});

When('the created entities are deleted through the adapter by {word}', async function (this: ScenarioContext, method: string) {
  const { db } = typeorm(this);
  const uuids = created(this).map((row) => row.uuid);
  if (method === 'bulk') {
    assert.equal(await db.bulkDelete(accountsOf(this), uuids), uuids.length);
    return;
  }
  for (const uuid of uuids) assert.equal(await db.delete(accountsOf(this), uuid), true);
});

When('the created entity is soft deleted twice', async function (this: ScenarioContext) {
  const { db } = typeorm(this);
  const uuid = created(this)[0]?.uuid as string;
  this.store('soft-deletes', [await db.softDelete(accountsOf(this), uuid), await db.softDelete(accountsOf(this), uuid)]);
});

When('the created entity is restored', async function (this: ScenarioContext) {
  assert.equal(await typeorm(this).db.restore(accountsOf(this), created(this)[0]?.uuid as string), true);
});

When('the immutable field {string} of the entity is changed', async function (this: ScenarioContext, field: string) {
  const { db } = typeorm(this);
  const subject = this.require<BddAccount>('account');
  this.store('error', await captureError(() => db.update(accountsOf(this), subject.uuid, { [field]: null } as never)));
});

When(
  'a statement on a missing table is run as {word} through the adapter',
  async function (this: ScenarioContext, statementKind: string) {
    assert.ok(statementKind === 'execute' || statementKind === 'scalars', `unknown statement kind ${statementKind}`);
    this.store('error', await captureError(() => rawAdapter(this)[statementKind]('SELECT * FROM bdd_missing_table')));
  },
);

When('the entity is selected by its email with a parameterised statement', async function (this: ScenarioContext) {
  const subject = this.require<BddAccount>('account');
  const { driver } = typeorm(this).service.dataSource;
  const sql = `SELECT ${driver.escape('rank')} AS ${driver.escape('rank')} FROM ${driver.escape('bdd_accounts')} WHERE ${driver.escape('email')} = ${driver.createParameter('email', 0)}`;
  const rows = await typeorm(this).db.execute<{ rank: number }[]>(sql, [subject.email]);
  this.store('selected', rows);
});

When('the constraint failures of the adapter are provoked', async function (this: ScenarioContext) {
  const { db } = typeorm(this);
  const address = `${uniqueName('dup')}@bdd.test`;
  await db.create(account(address, 0, null, typeorm(this).entities));
  const duplicate = await captureError(() => db.create(account(address, 0, null, typeorm(this).entities)));
  const author = await db.create(account(`${uniqueName('author')}@bdd.test`, 0, null, typeorm(this).entities));
  await db.create(Object.assign(new (typeorm(this).entities.Post)(), { title: 'kept', author }));
  const restricted = await captureError(() => db.delete(accountsOf(this), author.uuid));
  const missing = await captureError(() => db.create(Object.assign(new (typeorm(this).entities.Account)(), { email: null })));
  this.store('failures', { duplicate, restricted, missing });
});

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
  assert.equal((await raw.get(TypeOrmAdapter).search(accountsOf(this))).totalCount, 0);
  this.store('raw-threshold', raw.get(TypeOrmService).settings.countThreshold);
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
    .createQueryBuilder(typeorm(this).entities.Post, 'p')
    .innerJoinAndSelect('p.author', 'a')
    .where('a.uuid = :uuid', { uuid: author.uuid });
  this.store('posts', await db.executeSearchQuery(qb, { sort: [{ column: 'title' }], pagination: { page: 1, pageSize } }, { countThreshold: 100 }));
});

Then('the entity should be retrievable', async function (this: ScenarioContext) {
  const subject = this.require<AccountView>('account');
  assert.equal((await driver(this).findAccount(subject.uuid))?.email, subject.email);
});

Then('no entity should exist in the database', async function (this: ScenarioContext) {
  assert.equal(await driver(this).accountCount(), 0);
});

Then('the database session should remain usable', async function (this: ScenarioContext) {
  const before = await driver(this).accountCount();
  await driver(this).unitOfWork.createAccount(email(this, 'after-rollback'));
  assert.equal(await driver(this).accountCount(), before + 1);
});

Then('the outer transaction should be rolled back', async function (this: ScenarioContext) {
  assert.equal(this.require<Error>('error').message, 'boom');
  assert.equal(await driver(this).accountCount(), 0);
});

Then('both entities should be committed', async function (this: ScenarioContext) {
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

Then('only the independent entity should exist', async function (this: ScenarioContext) {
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

Then('the entity properties should reflect the updates', async function (this: ScenarioContext) {
  const subject = this.require<AccountView>('account');
  assert.equal((await driver(this).findAccount(subject.uuid))?.rank, 9);
});

Then('the entity should have rank {int}', async function (this: ScenarioContext, rank: number) {
  const subject = this.require<AccountView>('account');
  assert.equal((await driver(this).findAccount(subject.uuid))?.rank, rank);
});

Then('the entity update time should have moved', async function (this: ScenarioContext) {
  const before = this.require<BddAccount>('account');
  const after = await typeorm(this).db.getByUuid(accountsOf(this), before.uuid);
  assert.ok((after?.updatedAt.getTime() ?? 0) >= before.updatedAt.getTime());
});

Then('the entity and its relationships should be retrievable', async function (this: ScenarioContext) {
  const subject = this.require<AccountView>('account');
  assert.equal((await driver(this).findAccount(subject.uuid))?.email, subject.email);
  assert.equal(await driver(this).postCount(subject.uuid), 3);
});

Then('all entity types should be retrievable', async function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
  assert.equal(await driver(this).accountCount(), 1);
  assert.equal(await driver(this).totalPostCount(), 1);
  assert.ok((await driver(this).extraEntityCount()) >= 1);
});

Then('the appropriate error should be raised', function (this: ScenarioContext) {
  assert.ok(this.get('error') instanceof Error, 'expected the operation to fail');
});

Then('the transaction should be rolled back', async function (this: ScenarioContext) {
  assert.equal(await driver(this).accountCount(), 0);
});

Then('session should maintain consistency across atomic blocks', function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
});

Then('no transaction should be reported between the blocks', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('between'), false);
});

Then('the atomic marker should be set in both blocks and cleared only after the outermost one', function (this: ScenarioContext) {
  const { unitOfWork } = driver(this);
  assert.deepEqual(unitOfWork.observed, [true, true, true]);
  assert.equal(unitOfWork.outside(), false);
});

Then('no transaction should be reported outside an atomic block', function (this: ScenarioContext) {
  assert.equal(driver(this).inTransaction, false);
});

Then('the module providers should be exposed', function (this: ScenarioContext) {
  if (this.require<string>('adapter-type') === 'prisma') {
    const harness = prisma(this);
    assert.equal(harness.clientRef, harness.client);
    return;
  }
  const harness = typeorm(this);
  assert.equal(harness.dataSource.isInitialized, true);
  assert.equal(harness.app.get(TypeOrmService).dataSource, harness.dataSource);
  assert.equal(harness.app.get(TypeOrmAdapterPort), harness.db);
  assert.equal(harness.app.get(TypeOrmAdapter), harness.db);
  assert.equal(harness.app.get(TransactionRunner), harness.runner);
  assert.equal(harness.db.dataSource, harness.dataSource);
  assert.equal(harness.app.get(DataSource), harness.dataSource);
});

Then('the Postgres url should be {string}', function (this: ScenarioContext, url: string) {
  assert.equal(this.require<string>('postgres-url'), url);
});

Then('the error should keep the driver error as its cause', function (this: ScenarioContext) {
  assert.notEqual(this.require<Error>('error').cause, undefined);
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

Then('every created entity should be fetched by UUID through the adapter', async function (this: ScenarioContext) {
  const { db } = typeorm(this);
  for (const row of created(this)) {
    const found = await db.getByUuid(accountsOf(this), row.uuid);
    assert.ok(found instanceof typeorm(this).entities.Account);
    assert.equal(found.email, row.email);
  }
});

Then('no entity should be returned', function (this: ScenarioContext) {
  assert.equal(this.require<unknown>('fetched'), null);
});

Then('no created entity should be fetched by UUID through the adapter', async function (this: ScenarioContext) {
  for (const row of created(this)) assert.equal(await typeorm(this).db.getByUuid(accountsOf(this), row.uuid), null);
});

Then('the first soft delete should report success and the second failure', function (this: ScenarioContext) {
  assert.deepEqual(this.require<boolean[]>('soft-deletes'), [true, false]);
});

Then('the entity should be hidden but available with deleted rows', async function (this: ScenarioContext) {
  const { db } = typeorm(this);
  const uuid = created(this)[0]?.uuid as string;
  assert.equal(await db.getByUuid(accountsOf(this), uuid), null);
  assert.equal((await db.getByUuid(accountsOf(this), uuid, { withDeleted: true }))?.isDeleted, true);
  assert.equal((await db.search(accountsOf(this))).totalCount, 0);
  assert.equal((await db.search(accountsOf(this), {}, { withDeleted: true })).totalCount, 1);
});

Then('the entity should be visible again', async function (this: ScenarioContext) {
  const found = await typeorm(this).db.getByUuid(accountsOf(this), created(this)[0]?.uuid as string);
  assert.equal(found?.isDeleted, false);
});

Then('a DatabaseQueryError should be raised', function (this: ScenarioContext) {
  const error = this.get('error');
  assert.ok(error instanceof Error, 'expected the operation to fail');
  assert.equal(error.constructor.name, 'DatabaseQueryError');
});

Then('the adapter should remain usable', async function (this: ScenarioContext) {
  const rows = (await rawAdapter(this).execute('SELECT 1 AS one')) as { one: number | string }[];
  assert.deepEqual(rows.map(({ one }) => Number(one)), [1]);
});

When('the value {string} is bound to a statement run as {word}', async function (this: ScenarioContext, value: string, kind: string) {
  assert.ok(kind === 'execute' || kind === 'scalars', `unknown statement kind ${kind}`);
  this.store('selected', await rawAdapter(this)[kind]('SELECT $1::text AS bound', [value]));
});

Then('the statement should return the value {string} as {word}', function (this: ScenarioContext, value: string, kind: string) {
  assert.deepEqual(this.require<unknown>('selected'), kind === 'scalars' ? [value] : [{ bound: value }]);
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

Then('the posts should be {string} with a total of {int}', function (this: ScenarioContext, titles: string, total: number) {
  const result = this.require<{ items: BddPost[]; totalCount: number; totalCountEstimated: boolean }>('posts');
  assert.deepEqual(result.items.map((row) => row.title), titles.split(','));
  assert.equal(result.totalCount, total);
  assert.equal(result.totalCountEstimated, false);
});

function cell(name: string, text: string): unknown {
  if (text === 'null') return null;
  if (name === 'joined') return new Date(text);
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : text;
}

function memoryRows(world: ScenarioContext): Row[] {
  return world.require<Row[]>('memory-rows');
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

async function memorySearch(world: ScenarioContext, query: SearchQuery, maxItems?: number): Promise<void> {
  world.store('memory-result', undefined);
  const error = await captureError(() => {
    const options = maxItems === undefined ? {} : { maxItems };
    world.store('memory-result', searchInMemory(memoryRows(world), query, options));
  });
  world.store('error', error);
}

Given('the in-memory rows:', function (this: ScenarioContext, table: DataTable) {
  const parsed = table.hashes().map((row) => Object.fromEntries(Object.entries(row).map(([name, text]) => [name, cell(name, text)])));
  this.store('memory-rows', parsed);
  this.store('memory-original', parsed.map((row) => row['name']));
});

When(
  /^the rows are searched with the filter "([^"]+)" "([^"]+)" (.+?)(?: on page (\d+) of size (\d+))?$/,
  async function (this: ScenarioContext, field: string, operation: string, value: string, page?: string, size?: string) {
    const filter = { field, operation, value: parseValue(value) } as Filter;
    const query: SearchQuery = { filters: [filter] };
    if (typeof page === 'number' && typeof size === 'number') query.pagination = { page, pageSize: size };
    await memorySearch(this, query);
  },
);

When(
  'the rows are searched with the date filter {string} {string} {string}',
  async function (this: ScenarioContext, field: string, operation: string, date: string) {
    await memorySearch(this, { filters: [{ field, operation, value: new Date(date) } as Filter] });
  },
);

When('the rows are searched with the filters:', async function (this: ScenarioContext, table: DataTable) {
  const filters = table.hashes().map((row) => ({ field: row['field'], operation: row['operation'], value: parseValue(row['value'] as string) }));
  await memorySearch(this, { filters: filters as Filter[] });
});

When(
  /^the rows are searched sorted by ([A-Za-z, ]+?)(?: on page (\d+) of size (\d+)(?: limited to (\d+) items)?)?$/,
  async function (this: ScenarioContext, sorts: string, page?: number | null, size?: number | null, limit?: number | null) {
    const query: SearchQuery = { sort: parseSorts(sorts) };
    if (typeof page === 'number' && typeof size === 'number') query.pagination = { page, pageSize: size };
    await memorySearch(this, query, typeof limit === 'number' ? limit : undefined);
  },
);

When('the rows are searched without a query', async function (this: ScenarioContext) {
  this.store('error', await captureError(() => this.store('memory-result', searchInMemory(memoryRows(this)))));
});

When(
  'the rows are searched through matchesFilter with the filter {string} {string} {string}',
  function (this: ScenarioContext, field: string, operation: string, value: string) {
    const row = memoryRows(this)[0] as Row;
    this.store('row-matches', matchesFilter(row, { field, operation, value } as Filter));
  },
);

When(
  'the row at rank {int} is matched against the filter {string} {string} {string}',
  function (this: ScenarioContext, rank: number, field: string, operation: string, value: string) {
    const row = memoryRows(this).find((candidate) => candidate['rank'] === rank) as Row;
    this.store('row-matches', matchesFilter(row, { field, operation, value } as Filter));
  },
);

Then('the matching names are {string}', function (this: ScenarioContext, names: string) {
  const result = this.require<SearchResult<Row>>('memory-result');
  assert.equal(result.items.map((row) => row['name']).join(','), names);
});

Then('the total count is {int}', function (this: ScenarioContext, count: number) {
  assert.equal(this.require<SearchResult<Row>>('memory-result').totalCount, count);
});

Then('the total count is not estimated', function (this: ScenarioContext) {
  assert.equal(this.require<SearchResult<Row>>('memory-result').totalCountEstimated, false);
});

Then('the input rows are still in their original order', function (this: ScenarioContext) {
  assert.deepEqual(
    memoryRows(this).map((row) => row['name']),
    this.require<unknown[]>('memory-original'),
  );
});

Then('the row matches', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('row-matches'), true);
});

Then('the row does not match', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('row-matches'), false);
});

Given('the search count cache is enabled with a TTL of {int} seconds', function (this: ScenarioContext, ttlSeconds: number) {
  target(this).enableCountCache(ttlSeconds);
});

When('the cached search total expires', async function () {
  await sleep(1100);
});

Then('{int} EXPLAIN estimates should have run', function (this: ScenarioContext, count: number) {
  assert.equal(target(this).countExplains(), count);
});

When(
  'I read busy_timeout from a {word} sqlite connection configured with TIMEOUT {float}',
  async function (this: ScenarioContext, kind: string, seconds: number) {
    assert.equal(kind, 'typeorm', `unknown driver ${kind}`);
    const config = Object.assign(new SQLiteConfigSection(), { TIMEOUT: seconds });
    const source = new DataSource(buildSQLiteDataSourceOptions({ config }));
    await source.initialize();
    this.onCleanup(async () => {
      await source.destroy();
    });
    const rows = (await source.query('PRAGMA busy_timeout')) as { timeout: number }[];
    this.store('session-setting', String(rows[0]?.timeout));
  },
);
