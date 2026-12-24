import 'reflect-metadata';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Given, Then, When } from '@cucumber/cucumber';
import { Inject, Injectable, Module } from '@nestjs/common';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Transactional, SQLiteConfigSection, getTransactionRunnerToken } from '@archinest/core';
import { SQLiteModule, getDataSourceToken, getTypeOrmAdapterToken } from '@archinest/sqlite';
import type { TypeOrmAdapter } from '@archinest/sqlite';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

@Injectable()
class Items {
  constructor(
    @Inject(getTypeOrmAdapterToken('first')) readonly first: TypeOrmAdapter,
    @Inject(getTypeOrmAdapterToken('second')) readonly second: TypeOrmAdapter,
  ) {}

  private add(database: string, name: string): Promise<unknown> {
    const adapter = database === 'first' ? this.first : this.second;
    return adapter.execute('INSERT INTO items (name) VALUES (?)', [name]);
  }

  plain(database: string, name: string): Promise<unknown> {
    return this.add(database, name);
  }

  @Transactional('first')
  async onFirst(name: string, fail = false): Promise<void> {
    await this.add('first', name);
    if (fail) throw new Error('fail after write');
  }

  @Transactional('second')
  async onSecond(name: string): Promise<void> {
    await this.add('second', name);
  }

  @Transactional('first')
  async nested(first: string, second: string): Promise<void> {
    await this.add('first', first);
    await this.onSecond(second);
    throw new Error('outer fails');
  }
}

interface Databases {
  app: INestApplicationContext;
  items: Items;
  paths: Record<string, string>;
}

function databases(world: ScenarioContext): Databases {
  return world.require<Databases>('databases');
}

function temporaryDirectory(world: ScenarioContext): string {
  const directory = mkdtempSync(join(tmpdir(), 'archinest-multi-db-'));
  world.onCleanup(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function sqliteConfig(database: string): SQLiteConfigSection {
  return Object.assign(new SQLiteConfigSection(), { DATABASE: database });
}

Given('two SQLite databases {string} and {string}', async function (this: ScenarioContext, first: string, second: string) {
  const directory = temporaryDirectory(this);
  const paths: Record<string, string> = {};
  for (const name of [first, second]) {
    paths[name] = join(directory, `${name}.sqlite`);
    const database = new DatabaseSync(paths[name] as string);
    database.exec('CREATE TABLE items (name TEXT)');
    database.close();
  }

  @Module({
    imports: [first, second].map((name) => SQLiteModule.forRoot({ name, config: sqliteConfig(paths[name] as string) })),
    providers: [Items],
  })
  class TwoDatabasesModule {}

  const app = await NestFactory.createApplicationContext(TwoDatabasesModule, { logger: false, abortOnError: false });
  this.onCleanup(() => app.close());
  this.store('databases', { app, items: app.get(Items), paths });
});

Then(
  'the session manager of {string} is the session manager built again from its configuration',
  function (this: ScenarioContext, name: string) {
    const { app } = databases(this);
    assert.equal(app.get(getDataSourceToken(name)), app.get(getTypeOrmAdapterToken(name), { strict: false }).dataSource);
  },
);

Then('the session managers of {string} and {string} are different', function (this: ScenarioContext, first: string, second: string) {
  const { app } = databases(this);
  assert.notEqual(app.get(getDataSourceToken(first)), app.get(getDataSourceToken(second)));
  assert.notEqual(app.get(getTransactionRunnerToken(first)), app.get(getTransactionRunnerToken(second)));
});

When('an item {string} is added through the adapter of {string}', async function (this: ScenarioContext, value: string, name: string) {
  await databases(this).items.plain(name, value);
});

Then(
  'the registry of {string} returns the session manager of {string}',
  function (this: ScenarioContext, name: string, other: string) {
    const { app, items } = databases(this);
    const adapter = app.get<TypeOrmAdapter>(getTypeOrmAdapterToken(name));
    assert.equal(adapter, other === 'first' ? items.first : items.second);
  },
);

When('an item {string} is added in an atomic block on {string}', async function (this: ScenarioContext, value: string, name: string) {
  const { items } = databases(this);
  await (name === 'first' ? items.onFirst(value) : items.onSecond(value));
});

When(
  'an item {string} is added in an atomic block on {string} that fails',
  async function (this: ScenarioContext, value: string, name: string) {
    assert.equal(name, 'first');
    const error = await captureError(() => databases(this).items.onFirst(value, true));
    assert.ok(error instanceof Error);
  },
);

When(
  'an item {string} is added on {string} and {string} on {string} in nested atomic blocks, then the outer block fails',
  async function (this: ScenarioContext, first: string, _outer: string, second: string, _inner: string) {
    const error = await captureError(() => databases(this).items.nested(first, second));
    assert.ok(error instanceof Error);
  },
);

Then('the database {string} holds {int} items', function (this: ScenarioContext, name: string, count: number) {
  const database = new DatabaseSync(databases(this).paths[name] as string);
  try {
    const row = database.prepare('SELECT COUNT(*) AS total FROM items').get() as { total: number };
    assert.equal(row.total, count);
  } finally {
    database.close();
  }
});

When('a unit of work of a database is called outside the container', async function (this: ScenarioContext) {
  class Outside {
    @Transactional('first')
    async write(): Promise<void> {}
  }

  this.store('registry-error', await captureError(() => new Outside().write()));
});

Given('the SQLite database path cannot be opened', function (this: ScenarioContext) {
  this.store('sqlite-path', temporaryDirectory(this));
});

When('the session manager is requested from a fresh SQLite registry', async function (this: ScenarioContext) {
  const path = this.get<string>('sqlite-path') ?? ':memory:';

  @Module({ imports: [SQLiteModule.forRoot({ config: sqliteConfig(path) })] })
  class FreshModule {}

  this.store(
    'registry-error',
    await captureError(async () => {
      const app = await NestFactory.createApplicationContext(FreshModule, { logger: false, abortOnError: false });
      this.onCleanup(() => app.close());
      this.store('fresh-manager', app.get(getDataSourceToken()));
    }),
  );
});

Then('the registry should hand out a session manager', function (this: ScenarioContext) {
  assert.equal(this.get('registry-error'), undefined);
  assert.ok(this.get('fresh-manager'));
});

Then('the registry should refuse with {word}', function (this: ScenarioContext, name: string) {
  const error = this.get<Error>('registry-error');
  assert.ok(error instanceof Error, `expected ${name}`);
  assert.equal(error.constructor.name, name, error.message);
});
