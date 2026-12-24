import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import 'reflect-metadata';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import { BaseConfig, ConfigError } from '@archinest/core';
import type { KeycloakConfigSection } from '@archinest/core';
import { AuthenticatedUser, KeycloakAdapter, KeycloakMock } from '@archinest/keycloak';
import type { TokenClaims } from '@archinest/keycloak';
import { captureError, uniqueName } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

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

Given('a Keycloak {word} response with an unknown field {string}', async function (this: ScenarioContext, dto: string, field: string) {
  const keycloak = new KeycloakMock();
  this.store('keycloak-mock', keycloak);
  const name = uniqueName(dto);
  const extra = { [field]: 'later' };
  if (dto === 'KeycloakUser') {
    const id = await keycloak.users.create({ username: name, ...extra });
    this.store('keycloak-response', await keycloak.users.get(id));
  } else if (dto === 'KeycloakRole') {
    await keycloak.roles.createRealm({ name, ...extra });
    this.store('keycloak-response', await keycloak.roles.getRealm(name));
  } else if (dto === 'KeycloakClient') {
    const id = await keycloak.clients.create({ clientId: name, ...extra });
    this.store('keycloak-response', await keycloak.clients.get(id));
  } else {
    assert.equal(dto, 'KeycloakTokenClaims', `unsupported response ${dto}`);
    const token = await keycloak.issueToken({ username: 'alice', claims: { [field]: 'later' } });
    this.store('keycloak-response', (await keycloak.oidc.verifyToken(token)).claims);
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
    this.store('keycloak-config', FeatureConfig.load({ env }).KEYCLOAK);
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

Then('the {word} response keeps {string} in its extra fields', function (this: ScenarioContext, _dto: string, field: string) {
  assert.equal(this.require<Record<string, unknown>>('keycloak-response')[field], 'later');
});

Then('the Keycloak configuration issues include {string}', function (this: ScenarioContext, fragment: string) {
  const issues = this.require<string[]>('config-issues');
  assert.ok(issues.some((issue) => issue.includes(fragment)), issues.join(' | '));
});

Then(/^the Keycloak setting "([A-Z_]+)" is (.+)$/, function (this: ScenarioContext, name: string, literal: string) {
  const value = name
    .split('__')
    .reduce<unknown>((node, field) => (node as Record<string, unknown>)[field], this.require<KeycloakConfigSection>('keycloak-config'));
  assert.deepEqual(value, JSON.parse(literal));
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

Given('the token claims:', function (this: ScenarioContext, claims: string) {
  this.store('claims.input', JSON.parse(claims) as TokenClaims);
});

When('the claims are mapped to an authenticated user', async function (this: ScenarioContext) {
  const claims = this.require<TokenClaims>('claims.input');
  this.store('error', await captureError(() => this.store('kc.user', AuthenticatedUser.fromClaims(claims))));
});

Then('the authenticated user outcome should be {string}', function (this: ScenarioContext, outcome: string) {
  const error = this.get('error');
  if (error !== undefined) {
    assert.equal(error instanceof Error ? error.constructor.name : 'unknown', outcome);
    return;
  }
  const user = this.require<AuthenticatedUser>('kc.user');
  const summary = ['user', user.username ?? '-', user.realmRoles.join(','), user.scopes.join(',')].join(':');
  assert.equal(summary, outcome);
});

Then('printing the Keycloak configuration shows neither {string} nor {string}', function (this: ScenarioContext, first: string, second: string) {
  const config = this.require<KeycloakConfigSection>('keycloak-config');
  const printed = `${inspect(config, { depth: null })} ${JSON.stringify(config)}`;
  assert.ok(!printed.includes(first) && !printed.includes(second), printed);
});

Given('a Keycloak adapter with admin calls switched off', function (this: ScenarioContext) {
  const config = FeatureConfig.load({ env: { KEYCLOAK__SERVER_URL: 'http://keycloak.invalid' } }).KEYCLOAK;
  const adapter = new KeycloakAdapter(config);
  this.onCleanup(() => adapter.onModuleDestroy());
  this.store('keycloak-adapter', adapter);
});

When('the realm is read through that adapter', async function (this: ScenarioContext) {
  this.store('error', await captureError(() => this.require<KeycloakAdapter>('keycloak-adapter').realms.get()));
});

When('the client {string} is created in the mock', async function (this: ScenarioContext, clientId: string) {
  await mock(this).clients.create({ clientId });
});

Then('the client {string} is confidential with a service account', async function (this: ScenarioContext, clientId: string) {
  const client = await mock(this).clients.getByClientId(clientId);
  assert.deepEqual([client['publicClient'], client['serviceAccountsEnabled']], [false, true]);
});
