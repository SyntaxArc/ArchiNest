import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { TypeOrmConfigSection } from '@archinest/core';
import { buildPostgresUrl } from '@archinest/postgres-prisma';
import { buildPostgresDataSourceOptions } from '@archinest/postgres-typeorm';
import type { PostgresOverrides } from '@archinest/postgres-typeorm';
import type { ScenarioContext } from '../scenario_context.js';

type Options = ReturnType<typeof buildPostgresDataSourceOptions>;

function section(world: ScenarioContext): TypeOrmConfigSection {
  if (!world.has('typeorm-section')) world.store('typeorm-section', new TypeOrmConfigSection());
  return world.require<TypeOrmConfigSection>('typeorm-section');
}

function options(world: ScenarioContext): Options {
  return world.require<Options>('data-source-options');
}

When(
  'a PostgreSQL URL is built from the host {string}, port {int}, user {string}, password {string} and database {string}',
  function (this: ScenarioContext, host: string, port: number, user: string, password: string, database: string) {
    this.store('postgres-url', buildPostgresUrl({ HOST: host, PORT: port, USERNAME: user, PASSWORD: password, DATABASE: database }));
  },
);

Then('the PostgreSQL URL should be {string}', function (this: ScenarioContext, url: string) {
  assert.equal(this.require<string>('postgres-url'), url);
});

Given(
  'the TypeORM connection to {string} port {int} as {string} on the database {string} with a pool of {int}',
  function (this: ScenarioContext, host: string, port: number, user: string, database: string, pool: number) {
    Object.assign(section(this), { HOST: host, PORT: port, USERNAME: user, DATABASE: database, POOL_SIZE: pool });
  },
);

Given(
  'the TypeORM timeouts of idle {int}, statement {int}, lock {int}, connect {int} and slow {int}',
  function (this: ScenarioContext, idle: number, statement: number, lock: number, connect: number, slow: number) {
    Object.assign(section(this), {
      IDLE_TIMEOUT_MS: idle,
      STATEMENT_TIMEOUT_MS: statement,
      LOCK_TIMEOUT_MS: lock,
      CONNECT_TIMEOUT_MS: connect,
      SLOW_QUERY_MS: slow,
    });
  },
);

Given('the TypeORM SSL mode is {string}', function (this: ScenarioContext, mode: string) {
  Object.assign(section(this), { SSL_MODE: mode });
});

Given('the TypeORM override of the port to {int}', function (this: ScenarioContext, port: number) {
  this.store('overrides', { port } satisfies PostgresOverrides);
});

When('the TypeORM data source options are built', function (this: ScenarioContext) {
  const overrides = this.get<PostgresOverrides>('overrides');
  this.store('data-source-options', buildPostgresDataSourceOptions({ config: section(this), ...(overrides === undefined ? {} : { overrides }) }));
});

Then(
  'the data source options should have type {string} host {string} port {int} and pool size {int}',
  function (this: ScenarioContext, type: string, host: string, port: number, pool: number) {
    const built = options(this);
    assert.equal(built.type, type);
    assert.equal(built.host, host);
    assert.equal(built.port, port);
    assert.equal(built.poolSize, pool);
  },
);

Then('the data source options should have no extra timeouts', function (this: ScenarioContext) {
  const built = options(this);
  assert.equal(built.extra, undefined);
  assert.equal(built.connectTimeoutMS, undefined);
  assert.equal(built.maxQueryExecutionTime, undefined);
});

Then(
  'the data source options should carry the timeouts of idle {int}, statement {int}, lock {int}, connect {int} and slow {int}',
  function (this: ScenarioContext, idle: number, statement: number, lock: number, connect: number, slow: number) {
    const built = options(this);
    assert.deepEqual(built.extra, { idleTimeoutMillis: idle, statement_timeout: statement, lock_timeout: lock });
    assert.equal(built.connectTimeoutMS, connect);
    assert.equal(built.maxQueryExecutionTime, slow);
  },
);

Then('the data source TLS setting should be {word}', function (this: ScenarioContext, expectation: string) {
  const ssl = options(this).ssl;
  if (expectation === 'disabled') assert.equal(ssl, false);
  else assert.deepEqual(ssl, { rejectUnauthorized: false });
});
