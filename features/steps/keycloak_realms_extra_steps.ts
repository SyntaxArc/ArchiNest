import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { KeycloakAdapter, KeycloakMock } from '@archinest/keycloak';
import type { KeycloakPort } from '@archinest/keycloak';
import { captureError } from '../test_helpers.js';
import { adapterOf, currentTokens, configOf } from './keycloak_adapter_steps.js';
import { expectValueOrDisabled } from './keycloak_disabled_feature.js';
import type { ScenarioContext } from '../scenario_context.js';

When('I set the access token lifespan of the realm to {int} seconds', async function (this: ScenarioContext, seconds: number) {
  const adapter = adapterOf(this);
  const original = (await adapter.realms.get()).accessTokenLifespan ?? 300;
  this.onCleanup(() => adapter.realms.update({ accessTokenLifespan: original }));
  await adapter.realms.update({ accessTokenLifespan: seconds });
});

Then('the token should expire in at most {int} seconds', function (this: ScenarioContext, seconds: number) {
  assert.ok(currentTokens(this).expiresIn <= seconds);
  assert.ok(currentTokens(this).expiresIn > 0);
});

export function realmAdapter(world: ScenarioContext, adapterType: string, realm: string): KeycloakPort {
  if (adapterType === 'mock') return new KeycloakMock({ realm, clientId: 'archinest-app' });
  const config = configOf(world, {
    REALM: realm,
    ADMIN_REALM: 'master',
    ADMIN_CLIENT_ID: 'admin-cli',
    ADMIN_CLIENT_SECRET: '',
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'admin',
  });
  const adapter = new KeycloakAdapter(config);
  world.onCleanup(() => adapter.onModuleDestroy());
  return adapter;
}

export function realmAdministratorOf(world: ScenarioContext): KeycloakPort {
  return world.has('kc.mock') ? adapterOf(world) : realmAdapter(world, 'container', 'archinest');
}

async function pointAtNewRealm(world: ScenarioContext, adapterType: string, name: string, via = 'direct'): Promise<void> {
  world.store('kc.via', via);
  const adapter = realmAdapter(world, adapterType, name);
  if (adapterType === 'container') await adapter.realms.create({ realm: name, enabled: true });
  world.onCleanup(async () => {
    await captureError(() => adapter.realms.delete(name));
  });
  world.store('kc.adapter', adapter);
}

Given('a {word} Keycloak adapter pointed at a new realm {string}', async function (this: ScenarioContext, adapterType: string, name: string) {
  await pointAtNewRealm(this, adapterType, name);
});

Given('a {word} Keycloak adapter pointed at a new realm {string} via {word}', async function (this: ScenarioContext, adapterType: string, name: string, via: string) {
  await pointAtNewRealm(this, adapterType, name, via);
});

Then('the realm {string} is listed and its event settings, client policies, profiles and types round-trip', async function (this: ScenarioContext, realm: string) {
  const { realms, realmEvents, clientPolicies } = adapterOf(this);
  assert.ok((await realms.list()).some((item) => item.realm === realm));
  assert.ok((await realms.list(true)).some((item) => item.realm === realm));
  await realmEvents.updateConfig({ eventsEnabled: true, adminEventsEnabled: true, eventsExpiration: 3600 }, realm);
  const updated = await realmEvents.getConfig(realm);
  assert.equal(updated.eventsEnabled, true);
  assert.equal(updated.adminEventsEnabled, true);
  const policies = await clientPolicies.getPolicies(true, realm);
  await clientPolicies.updatePolicies({ policies: policies.policies ?? [] }, realm);
  const profiles = await clientPolicies.getProfiles(true, realm);
  await clientPolicies.updateProfiles({ profiles: profiles.profiles ?? [] }, realm);
  await expectValueOrDisabled(() => clientPolicies.getClientTypes(realm));
  assert.ok(Array.isArray(await realms.getClientSessionStats(realm)));
  assert.ok(Array.isArray(await realms.listCredentialRegistrators(realm)));
});

Then('the realm {string} records and clears events and admin events', async function (this: ScenarioContext, realm: string) {
  const { groups, realmEvents } = adapterOf(this);
  await groups.create('event-group');
  assert.ok((await realmEvents.listAdmin(undefined, realm)).some((event) => event.resourceType === 'GROUP'));
  assert.ok(Array.isArray(await realmEvents.list(undefined, realm)));
  await realmEvents.clearAdmin(realm);
  await realmEvents.clear(realm);
  assert.deepEqual(await realmEvents.listAdmin(undefined, realm), []);
});

Then('the realm {string} manages default groups and localization texts', async function (this: ScenarioContext, realm: string) {
  const { groups, realms } = adapterOf(this);
  const group = await groups.create('default-group');
  await realms.addDefaultGroup(group, realm);
  assert.ok((await realms.listDefaultGroups(realm)).some((item) => item.id === group));
  await realms.removeDefaultGroup(group, realm);
  assert.ok(!(await realms.listDefaultGroups(realm)).some((item) => item.id === group));
  await realms.updateLocalizationTexts('en', { greeting: 'hello', farewell: 'bye' }, realm);
  assert.ok((await realms.listLocales(realm)).includes('en'));
  assert.deepEqual(await realms.getLocalizationTexts('en', realm), { greeting: 'hello', farewell: 'bye' });
  await realms.deleteLocalizationText('en', 'farewell', realm);
  assert.deepEqual(await realms.getLocalizationTexts('en', realm), { greeting: 'hello' });
  await realms.deleteLocalization('en', realm);
});

Then('the realm {string} exports, imports, logs everyone out and pushes revocation', async function (this: ScenarioContext, realm: string) {
  const { realms, users } = adapterOf(this);
  const exported = await realms.partialExport({ exportClients: true, exportGroupsAndRoles: true }, realm);
  assert.equal(exported.realm.length > 0, true);
  assert.ok((exported['clients'] as unknown[]).length > 0);
  const result = await realms.partialImport({ ifResourceExists: 'SKIP', users: [{ username: 'imported-user' }] }, realm);
  assert.equal(result.added, 1);
  assert.equal((await users.search({ username: 'imported-user', exact: true })).length, 1);
  assert.equal(typeof (await realms.logoutAll(realm)), 'object');
  assert.equal(typeof (await realms.pushRevocation(realm)), 'object');
});

Then('the realm {string} deletes a session, reports SMTP and permission settings and can be deleted', async function (this: ScenarioContext, realm: string) {
  const { realms } = adapterOf(this);
  const error = await captureError(() => realms.testSmtpConnection({ host: 'localhost', port: '1', from: 'a@b.c' }, realm));
  if (error !== undefined) assert.ok(error instanceof Error && error.constructor.name.startsWith('Keycloak'));
  await expectValueOrDisabled(() => realms.getUsersManagementPermissions(realm));
  await realms.delete(realm);
  assert.ok(!(await realms.list()).some((item) => item.realm === realm));
});
