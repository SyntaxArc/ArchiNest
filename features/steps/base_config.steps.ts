import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { ConfigError, buildConfig } from '@archinest/core';
import type { BaseConfig } from '@archinest/core';
import { CONFIG_CLASSES, parseSettings, settingAt } from '../support/config-fixtures.js';
import type { ConfigKind } from '../support/config-fixtures.js';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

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
