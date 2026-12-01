import 'reflect-metadata';
import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import { BaseConfig, ConfigError, buildConfig } from '@archinest/core';
import type { KeycloakConfigSection } from '@archinest/core';
import { AuthenticatedUser, KeycloakMock } from '@archinest/keycloak';
import { captureError, uniqueName } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

class FeatureConfig extends BaseConfig {}

function mock(world: ScenarioContext): KeycloakMock {
  return world.require<KeycloakMock>('keycloak-mock');
}

function user(world: ScenarioContext): AuthenticatedUser {
  return world.require<AuthenticatedUser>('authenticated-user');
}

Given('a Keycloak mock', function (this: ScenarioContext) {
  this.store('keycloak-mock', new KeycloakMock());
});

Given('a Keycloak {word} created with an unknown field {string}', async function (this: ScenarioContext, resource: string, field: string) {
  const keycloak = mock(this);
  const name = uniqueName(resource);
  const extra = { [field]: 'later' };
  if (resource === 'user') {
    const id = await keycloak.users.create({ username: name, ...extra });
    this.store('keycloak-response', await keycloak.users.get(id));
  } else if (resource === 'role') {
    await keycloak.roles.createRealm({ name, ...extra });
    this.store('keycloak-response', await keycloak.roles.getRealm(name));
  } else {
    const id = await keycloak.clients.create({ clientId: name, ...extra });
    this.store('keycloak-response', await keycloak.clients.get(id));
  }
});

Given('a Keycloak user {string} exists in the mock', async function (this: ScenarioContext, username: string) {
  await mock(this).users.create({ username });
});

Given('token claims:', function (this: ScenarioContext, source: string) {
  this.store('token-claims', JSON.parse(source) as Record<string, unknown>);
});

Given('the Keycloak environment variables:', function (this: ScenarioContext, table: DataTable) {
  this.store('keycloak-env', Object.fromEntries(table.hashes().map((row) => [row['name'], row['value']])));
});

When('a token is issued with the unknown claim {string} set to {string}', async function (this: ScenarioContext, claim: string, value: string) {
  this.store('issued-token', await mock(this).issueToken({ username: 'alice', claims: { [claim]: value } }));
});

When('the token is verified by the mock', async function (this: ScenarioContext) {
  this.store('authenticated-user', await mock(this).oidc.verifyToken(this.require<string>('issued-token')));
});

When('the authenticated user is built from the claims', async function (this: ScenarioContext) {
  this.store('authenticated-user', undefined);
  this.store(
    'error',
    await captureError(() => {
      this.store('authenticated-user', AuthenticatedUser.fromClaims(this.require<Record<string, unknown>>('token-claims')));
    }),
  );
});

When('the Keycloak configuration is loaded from the environment', async function (this: ScenarioContext) {
  const env = this.require<Record<string, string>>('keycloak-env');
  const error = await captureError(() => {
    this.store('keycloak-config', buildConfig(FeatureConfig, env).KEYCLOAK);
  });
  this.store('error', error);
  if (error instanceof ConfigError) this.store('config-issues', error.issues);
});

When('the user {string} is read from the mock', async function (this: ScenarioContext, username: string) {
  this.store('error', await captureError(() => mock(this).users.getByUsername(username)));
});

When('the Keycloak user {string} is created again in the mock', async function (this: ScenarioContext, username: string) {
  this.store('error', await captureError(() => mock(this).users.create({ username })));
});

Then('the {word} response keeps {string} in its representation', function (this: ScenarioContext, _resource: string, field: string) {
  assert.equal(this.require<Record<string, unknown>>('keycloak-response')[field], 'later');
});

Then('the authenticated user keeps the claim {string} equal to {string}', function (this: ScenarioContext, claim: string, value: string) {
  assert.equal(user(this).claims[claim], value);
});

Then('the Keycloak configuration issues include {string}', function (this: ScenarioContext, fragment: string) {
  const issues = this.require<string[]>('config-issues');
  assert.ok(issues.some((issue) => issue.includes(fragment)), issues.join(' | '));
});

Then(/^the Keycloak setting "([A-Z_]+)" is (.+)$/, function (this: ScenarioContext, name: string, literal: string) {
  assert.deepEqual((this.require<KeycloakConfigSection>('keycloak-config') as unknown as Record<string, unknown>)[name], JSON.parse(literal));
});

Then(/^the authenticated user attribute "(\w+)" is (.+)$/, function (this: ScenarioContext, name: string, literal: string) {
  const actual = (user(this) as unknown as Record<string, unknown>)[name];
  assert.deepEqual(actual, literal === 'undefined' ? undefined : (JSON.parse(literal) as unknown));
});

Then(/^the authenticated user check "(\w+) ?([^"]*)" is (true|false)$/, function (this: ScenarioContext, method: string, args: string, expected: string) {
  const subject = user(this);
  const parts = args.split(' ').filter((part) => part !== '');
  const list = (text: string): string[] => text.split(',');
  const single = parts[0] as string;
  const result: boolean = (() => {
    switch (method) {
      case 'hasRealmRole':
        return subject.hasRealmRole(single);
      case 'hasClientRole':
        return subject.hasClientRole(single, parts[1] as string);
      case 'hasRole':
        return subject.hasRole(single, parts[1]);
      case 'hasAnyRole':
        return subject.hasAnyRole(list(single), parts[1]);
      case 'hasAllRoles':
        return subject.hasAllRoles(list(single), parts[1]);
      case 'hasScope':
        return subject.hasScope(single);
      case 'hasAllScopes':
        return subject.hasAllScopes(list(single));
      default:
        throw new Error(`unknown check ${method}`);
    }
  })();
  assert.equal(result, expected === 'true');
});
