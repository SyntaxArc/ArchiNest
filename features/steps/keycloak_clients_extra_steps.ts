import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import type { KeycloakClient } from '@archinest/keycloak';
import { adapterOf, expectFailure, ignoringErrors } from './keycloak_adapter_steps.js';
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
  await expectFailure(() => adapterOf(this).clients.create({ clientId }), name);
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
