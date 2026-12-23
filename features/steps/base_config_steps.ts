import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { ConfigError, OutOfRangeError, PaginationDto, TypeOrmConfigSection, buildConfig, usePaginationSettings } from '@archinest/core';
import type { BaseConfig } from '@archinest/core';
import { buildPostgresUrl } from '@archinest/postgres-prisma';
import { buildPostgresDataSourceOptions } from '@archinest/postgres-typeorm';
import type { PostgresOverrides } from '@archinest/postgres-typeorm';
import { CONFIG_CLASSES, captureError, parseSettings, settingAt } from '../test_helpers.js';
import type { ConfigKind } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

function configClass(world: ScenarioContext): (typeof CONFIG_CLASSES)[ConfigKind] {
  return CONFIG_CLASSES[world.get<ConfigKind>('config-kind') ?? 'plain'];
}

function built(world: ScenarioContext): BaseConfig {
  return world.require<BaseConfig>('config');
}

function configError(world: ScenarioContext): ConfigError {
  const error = world.get('error');
  assert.ok(error instanceof ConfigError, 'the configuration was accepted');
  return error;
}

async function build(world: ScenarioContext, env?: Record<string, string>): Promise<void> {
  const Config = configClass(world);
  world.store('config', undefined);
  world.onCleanup(() => usePaginationSettings(undefined));
  const error = await captureError(() => {
    world.store('config', env === undefined ? buildConfig(Config) : buildConfig(Config, env));
  });
  world.store('error', error);
}

Given('a custom BaseConfig instance', function (this: ScenarioContext) {
  this.store('config-kind', 'plain');
});

Given('a custom BaseConfig instance that derives the application name from the Postgres database', function (this: ScenarioContext) {
  this.store('config-kind', 'derived');
});

Given('a custom BaseConfig instance with a billing section', function (this: ScenarioContext) {
  this.store('config-kind', 'billing');
});

Given('a custom BaseConfig instance with a TypeORM Postgres section', function (this: ScenarioContext) {
  this.store('config-kind', 'typeorm');
});

Given('the environment variable {string} is set to {string}', function (this: ScenarioContext, name: string, value: string) {
  this.setEnv(name, value);
});

When('the configuration is initialized', async function (this: ScenarioContext) {
  await build(this, {});
});

When('the configuration is built from an empty environment', async function (this: ScenarioContext) {
  await build(this, {});
});

When('the configuration is built from the process environment', async function (this: ScenarioContext) {
  await build(this);
});

When('the configuration is built from the settings {string}', async function (this: ScenarioContext, settings: string) {
  await build(this, parseSettings(settings));
});

Then('the attribute {string} should exist', function (this: ScenarioContext, attribute: string) {
  assert.ok(attribute in built(this), `${attribute} is missing`);
  assert.equal(typeof (built(this) as unknown as Record<string, unknown>)[attribute], 'object');
});

Then('the setting {string} should be {string}', function (this: ScenarioContext, path: string, value: string) {
  assert.equal(this.get('error'), undefined, 'the configuration was rejected');
  assert.equal(settingAt(built(this), path), value);
});

Then('the configuration is accepted', function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined, this.get('error') instanceof Error ? (this.get('error') as Error).message : '');
});

Then('the configuration should be {word}', function (this: ScenarioContext, outcome: string) {
  if (outcome === 'accepted') assert.equal(this.get('error'), undefined, (this.get('error') as Error | undefined)?.message);
  else configError(this);
});

Then('the configuration is rejected with the issue {string}', function (this: ScenarioContext, issue: string) {
  const issues = configError(this).issues;
  assert.ok(issues.some((candidate) => candidate.includes(issue)), `no issue contains "${issue}": ${issues.join(' | ')}`);
});

Then('the ConfigError message starts with {string}', function (this: ScenarioContext, prefix: string) {
  assert.ok(configError(this).message.startsWith(prefix));
});

Then('the Keycloak issuer should be {string}', function (this: ScenarioContext, issuer: string) {
  assert.equal(built(this).KEYCLOAK.issuer, issuer);
});

Then('the serialized configuration should not contain {string}', function (this: ScenarioContext, secret: string) {
  assert.equal(JSON.stringify(built(this)).includes(secret), false);
});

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

Then('pagination of page {int} with size {int} should be accepted', function (this: ScenarioContext, page: number, pageSize: number) {
  assert.equal(PaginationDto.validate({ page, pageSize }).pageSize, pageSize);
});

Then('pagination of page {int} with size {int} should be rejected as out of range', function (this: ScenarioContext, page: number, pageSize: number) {
  assert.throws(() => PaginationDto.validate({ page, pageSize }), OutOfRangeError);
});
