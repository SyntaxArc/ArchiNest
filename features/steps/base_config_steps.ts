import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Given, Then, When } from '@cucumber/cucumber';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { BaseConfig, ConfigError, ConfigModule, OutOfRangeError, PaginationDto } from '@archinest/core';
import type { ConfigSources } from '@archinest/core';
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

async function build(world: ScenarioContext, sources: ConfigSources): Promise<void> {
  world.store('config', undefined);
  const error = await captureError(() => {
    world.store('config', configClass(world).load(sources));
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

Given('BaseConfig is not initialized globally', function () {
  BaseConfig.clearGlobal();
});

Given('an env file with key {string} and value {string}', async function (this: ScenarioContext, key: string, value: string) {
  const directory = await mkdtemp(join(tmpdir(), 'archinest-config-'));
  this.onCleanup(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, '.env');
  await writeFile(file, `${key}=${value}\n`);
  this.store('env-file', file);
});

Given('the environment variable {string} is set to {string}', function (this: ScenarioContext, name: string, value: string) {
  this.setEnv(name, value);
});

When('the configuration is initialized', async function (this: ScenarioContext) {
  await build(this, { env: {} });
});

When('BaseConfig is initialized from the env file', async function (this: ScenarioContext) {
  await build(this, { envFile: this.require<string>('env-file') });
});

When('the global configuration is set', function (this: ScenarioContext) {
  this.onCleanup(() => BaseConfig.clearGlobal());
  const config = this.get<BaseConfig>('config') ?? configClass(this).load({ env: {} });
  this.store('config', config);
  BaseConfig.setGlobal(config);
});

When('retrieving global configuration', async function (this: ScenarioContext) {
  this.store('error', await captureError(() => BaseConfig.globalConfig()));
});

When('an application imports ConfigModule with the settings {string}', async function (this: ScenarioContext, settings: string) {
  const AppConfig = configClass(this);
  @Module({ imports: [ConfigModule.forRoot(AppConfig, { env: parseSettings(settings) })] })
  class AppModule {}

  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  this.onCleanup(async () => {
    await app.close();
    BaseConfig.clearGlobal();
  });
  this.store('config', app.get<BaseConfig>(AppConfig));
});

When('the configuration is built from an empty environment', async function (this: ScenarioContext) {
  await build(this, { env: {} });
});

When('the configuration is built from the process environment', async function (this: ScenarioContext) {
  await build(this, {});
});

When('the configuration is built from the settings {string}', async function (this: ScenarioContext, settings: string) {
  await build(this, { env: parseSettings(settings) });
});

Then('the attribute {string} should exist', function (this: ScenarioContext, attribute: string) {
  assert.ok(attribute in built(this), `${attribute} is missing`);
});

Then('retrieving global configuration should return the same instance', function (this: ScenarioContext) {
  assert.equal(BaseConfig.globalConfig(), built(this));
});

Then('the global configuration should be the one that is injected into providers', function (this: ScenarioContext) {
  assert.equal(BaseConfig.globalConfig(), built(this));
});

Then('an error should be raised with message {string}', function (this: ScenarioContext, message: string) {
  const error = this.get('error');
  assert.ok(error instanceof Error, 'no error was raised');
  assert.ok(error.message.includes(message), error.message);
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

function options(world: ScenarioContext): Options {
  return world.require<Options>('data-source-options');
}

When('a PostgreSQL configuration is built from the DSN {string}', async function (this: ScenarioContext, dsn: string) {
  await build(this, { env: { POSTGRES__POSTGRES_DSN: dsn } });
});

Then(
  'the PostgreSQL connection parts should be user {string}, password {string}, host {string}, port {int} and database {string}',
  function (this: ScenarioContext, user: string, password: string, host: string, port: number, database: string) {
    const { USERNAME, PASSWORD, HOST, PORT, DATABASE } = built(this).POSTGRES;
    assert.deepEqual({ USERNAME, PASSWORD, HOST, PORT, DATABASE }, { USERNAME: user, PASSWORD: password, HOST: host, PORT: port, DATABASE: database });
  },
);

When(
  'a PostgreSQL URL is built from the host {string}, port {int}, user {string}, password {string} and database {string}',
  function (this: ScenarioContext, host: string, port: number, user: string, password: string, database: string) {
    this.store('postgres-url', buildPostgresUrl({ HOST: host, PORT: port, USERNAME: user, PASSWORD: password, DATABASE: database }));
  },
);

Then('the PostgreSQL URL should be {string}', function (this: ScenarioContext, url: string) {
  assert.equal(this.require<string>('postgres-url'), url);
});

Given('the TypeORM override of the port to {int}', function (this: ScenarioContext, port: number) {
  this.store('overrides', { port } satisfies PostgresOverrides);
});

When('the TypeORM data source options are built from the settings {string}', async function (this: ScenarioContext, settings: string) {
  await build(this, { env: parseSettings(settings) });
  const overrides = this.get<PostgresOverrides>('overrides');
  this.store(
    'data-source-options',
    buildPostgresDataSourceOptions({ config: built(this).POSTGRES, ...(overrides === undefined ? {} : { overrides }) }),
  );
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

function timeouts(world: ScenarioContext): Record<string, unknown> {
  const { extra, maxQueryExecutionTime } = options(world);
  const { statement_timeout: statement, lock_timeout: lock } = (extra ?? {}) as Record<string, unknown>;
  return { statement, lock, slow: maxQueryExecutionTime };
}

Then('the data source options should have no extra timeouts', function (this: ScenarioContext) {
  assert.deepEqual(timeouts(this), { statement: undefined, lock: undefined, slow: undefined });
});

Then(
  'the data source options should carry a statement timeout of {int}, a lock timeout of {int} and a slow query limit of {int}',
  function (this: ScenarioContext, statement: number, lock: number, slow: number) {
    assert.deepEqual(timeouts(this), { statement, lock, slow });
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
