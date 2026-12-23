import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import type { KeycloakClient } from '@archinest/keycloak';
import { captureError } from '../test_helpers.js';
import { adapterOf, expectFailure, ignoringErrors } from './keycloak_adapter_steps.js';
import { expectValueOrDisabled } from './keycloak_disabled_feature.js';
import type { ScenarioContext } from '../scenario_context.js';

function clientUuid(world: ScenarioContext): string {
  return world.require<string>('kc.clientUuid');
}

When(
  'I create the confidential client {string} with the secret {string} and service accounts',
  async function (this: ScenarioContext, clientId: string, secret: string) {
    const adapter = adapterOf(this);
    const id = await adapter.clients.create({ clientId, publicClient: false, serviceAccountsEnabled: true, secret });
    this.onCleanup(ignoringErrors(() => adapter.clients.delete(id)));
    this.store('kc.clientUuid', id);
  },
);

Then('creating the client {string} again should fail with {word}', async function (this: ScenarioContext, clientId: string, name: string) {
  await expectFailure(() => adapterOf(this).clients.create({ clientId }, false), name);
});

Then('the client {string} should be found by its uuid and by its client id', async function (this: ScenarioContext, clientId: string) {
  const adapter = adapterOf(this);
  assert.equal((await adapter.clients.get(clientUuid(this))).clientId, clientId);
  assert.equal((await adapter.clients.getByClientId(clientId)).id, clientUuid(this));
});

Then('the client list filtered by {string} should contain it once', async function (this: ScenarioContext, clientId: string) {
  const listed: KeycloakClient[] = await adapterOf(this).clients.list({ clientId });
  assert.deepEqual(listed.map((client) => client.id), [clientUuid(this)]);
});

Then('the secret of the client should be {string}', async function (this: ScenarioContext, secret: string) {
  assert.equal(await adapterOf(this).clients.getSecret(clientUuid(this)), secret);
});

When('I regenerate the secret of the client', async function (this: ScenarioContext) {
  this.store('kc.newSecret', await adapterOf(this).clients.regenerateSecret(clientUuid(this)));
});

Then('the secret of the client should differ from {string}', async function (this: ScenarioContext, secret: string) {
  const regenerated = await adapterOf(this).clients.getSecret(clientUuid(this));
  assert.notEqual(regenerated, secret);
  assert.equal(regenerated, this.require<string>('kc.newSecret'));
});

Then('the service account user of the client should be {string}', async function (this: ScenarioContext, username: string) {
  assert.equal((await adapterOf(this).clients.getServiceAccountUser(clientUuid(this))).username, username);
});

When('I update the description of the client to {string}', async function (this: ScenarioContext, description: string) {
  await adapterOf(this).clients.update(clientUuid(this), { description });
});

Then('the description of the client should be {string}', async function (this: ScenarioContext, description: string) {
  assert.equal((await adapterOf(this).clients.get(clientUuid(this))).description, description);
});

When('I delete the client', async function (this: ScenarioContext) {
  await adapterOf(this).clients.delete(clientUuid(this));
});

Then('reading the deleted client should fail with {word}', async function (this: ScenarioContext, name: string) {
  await expectFailure(() => adapterOf(this).clients.get(clientUuid(this)), name);
});

async function clientId(world: ScenarioContext, name: string): Promise<string> {
  return (await adapterOf(world).clients.getByClientId(name)).id;
}

When('I list, read and update the client {string} by its UUID', async function (this: ScenarioContext, name: string) {
  const { clients } = adapterOf(this);
  const id = await clientId(this, name);
  this.store('kc.listedClients', await clients.list({ clientId: name }));
  await clients.update(id, { clientId: name, description: 'updated' });
});

Then('the client {string} is found by client id and carries the new description', async function (this: ScenarioContext, name: string) {
  assert.deepEqual(this.require<KeycloakClient[]>('kc.listedClients').map((client) => client.clientId), [name]);
  assert.equal((await adapterOf(this).clients.getByClientId(name)).description, 'updated');
});

Then('the client {string} has a secret that can be regenerated and rotated', async function (this: ScenarioContext, name: string) {
  const { clients } = adapterOf(this);
  const id = await clientId(this, name);
  const before = await clients.getSecret(id);
  assert.ok(before);
  assert.notEqual(await clients.regenerateSecret(id), before);
  for (const operation of [() => clients.getRotatedSecret(id), () => clients.invalidateRotatedSecret(id)]) {
    const error = await captureError(operation);
    if (error !== undefined) assert.equal((error as Error).constructor.name, 'KeycloakResourceNotFoundError');
  }
  assert.ok(await clients.regenerateRegistrationAccessToken(id));
  assert.ok((await clients.getServiceAccountUser(id)).username.startsWith('service-account-'));
});

Then('the client {string} evaluates example tokens, mappers, scope roles and installation config', async function (this: ScenarioContext, name: string) {
  const { clients, clientEvaluation } = adapterOf(this);
  const id = await clientId(this, name);
  const evaluationQuery = this.has('kc.mock') ? {} : { userId: (await clients.getServiceAccountUser(id)).id };
  assert.equal((await clientEvaluation.generateAccessToken(id, evaluationQuery))['azp'], name);
  assert.equal(typeof (await clientEvaluation.generateIdToken(id, evaluationQuery)), 'object');
  assert.equal(typeof (await clientEvaluation.generateUserinfo(id, evaluationQuery)), 'object');
  assert.ok(Array.isArray(await clientEvaluation.listProtocolMappers(id)));
  assert.ok(Array.isArray(await clientEvaluation.listGrantedScopeRoles(id, id)));
  assert.ok(Array.isArray(await clientEvaluation.listNotGrantedScopeRoles(id, id)));
  const installation = await clientEvaluation.getInstallationProvider(id, 'keycloak-oidc-keycloak-json');
  assert.ok(JSON.stringify(installation).includes(name));
});

Then('the client {string} counts sessions, registers a node and reports management permissions', async function (this: ScenarioContext, name: string) {
  const { clients } = adapterOf(this);
  const id = await clientId(this, name);
  assert.equal(typeof (await clients.countSessions(id)), 'number');
  assert.equal(typeof (await clients.countOfflineSessions(id)), 'number');
  assert.ok(Array.isArray(await clients.listUserSessions(id)));
  assert.ok(Array.isArray(await clients.listOfflineSessions(id)));
  const node = 'node1.example.com';
  await clients.registerNode(id, node);
  const registered = (await clients.get(id))['registeredNodes'] as Record<string, unknown>;
  assert.ok(Object.keys(registered).includes(node));
  await clients.unregisterNode(id, node);
  for (const operation of [() => clients.pushRevocation(id), () => clients.testNodesAvailable(id)]) {
    const error = await captureError(operation);
    if (error !== undefined) assert.ok(error instanceof Error && error.constructor.name.startsWith('Keycloak'));
  }
  await expectValueOrDisabled(() => clients.getManagementPermissions(id));
});

When('I delete the client {string} by its UUID', async function (this: ScenarioContext, name: string) {
  const id = await clientId(this, name);
  this.store('kc.deletedClient', id);
  await adapterOf(this).clients.delete(id);
});

Then('the deleted client is no longer found', async function (this: ScenarioContext) {
  await expectFailure(() => adapterOf(this).clients.get(this.require<string>('kc.deletedClient')), 'KeycloakResourceNotFoundError');
});
