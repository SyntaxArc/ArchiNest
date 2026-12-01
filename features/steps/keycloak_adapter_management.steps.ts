import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import type { KeycloakClient } from '@archinest/keycloak';
import { adapterOf, currentUserId, expectFailure, ignoringErrors } from '../support/keycloak-support.js';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

function groupId(world: ScenarioContext): string {
  return world.require<string>('kc.groupId');
}

function clientUuid(world: ScenarioContext): string {
  return world.require<string>('kc.clientUuid');
}

When('I create the group {string} and the child group {string}', async function (this: ScenarioContext, name: string, child: string) {
  const adapter = adapterOf(this);
  const id = await adapter.groups.create(name);
  this.onCleanup(ignoringErrors(() => adapter.groups.delete(id)));
  const childId = await adapter.groups.create(child, id);
  this.store('kc.groupId', id);
  this.store('kc.childGroupId', childId);
});

When('I set the attribute tier of the group to {string}', async function (this: ScenarioContext, tier: string) {
  await adapterOf(this).groups.update(groupId(this), { attributes: { tier: [tier] } });
});

When('I add the user to the group', async function (this: ScenarioContext) {
  await adapterOf(this).groups.addUser(currentUserId(this), groupId(this));
});

Then('the group should be listed by the search {string}', async function (this: ScenarioContext, term: string) {
  const found = await adapterOf(this).groups.list({ search: term });
  assert.ok(found.some((group) => group.id === groupId(this)));
});

Then('the group attribute tier should be {string}', async function (this: ScenarioContext, tier: string) {
  assert.deepEqual((await adapterOf(this).groups.get(groupId(this))).attributes?.['tier'], [tier]);
});

Then('the group should have the member', async function (this: ScenarioContext) {
  const members = await adapterOf(this).groups.listMembers(groupId(this));
  assert.deepEqual(members.map((member) => member.id), [currentUserId(this)]);
});

Then('the user should belong to the group', async function (this: ScenarioContext) {
  const groups = await adapterOf(this).groups.listForUser(currentUserId(this));
  assert.deepEqual(groups.map((group) => group.id), [groupId(this)]);
});

Then('creating the group {string} again should fail with {word}', async function (this: ScenarioContext, name: string, error: string) {
  await expectFailure(() => adapterOf(this).groups.create(name), error);
});

When('I assign the realm role {string} to the group', async function (this: ScenarioContext, role: string) {
  await adapterOf(this).roleMappings.assignGroupRealmRoles(groupId(this), [role]);
});

When('I unassign the realm role {string} from the group', async function (this: ScenarioContext, role: string) {
  await adapterOf(this).roleMappings.unassignGroupRealmRoles(groupId(this), [role]);
});

When('I remove the user from the group', async function (this: ScenarioContext) {
  await adapterOf(this).groups.removeUser(currentUserId(this), groupId(this));
});

Then('the group should have no members', async function (this: ScenarioContext) {
  assert.deepEqual(await adapterOf(this).groups.listMembers(groupId(this)), []);
});

When('I delete the child group and the group', async function (this: ScenarioContext) {
  const adapter = adapterOf(this);
  await adapter.groups.delete(this.require<string>('kc.childGroupId'));
  await adapter.groups.delete(groupId(this));
});

Then('reading the deleted group should fail with {word}', async function (this: ScenarioContext, name: string) {
  await expectFailure(() => adapterOf(this).groups.get(groupId(this)), name);
});

Then('the total user count should include the user', async function (this: ScenarioContext) {
  assert.ok((await adapterOf(this).users.count()) >= 1);
});

When('I delete the password credential of the user', async function (this: ScenarioContext) {
  const adapter = adapterOf(this);
  const credentials = await adapter.users.listCredentials(currentUserId(this));
  const password = credentials.find((credential) => credential.type === 'password');
  assert.ok(password !== undefined);
  await adapter.users.deleteCredential(currentUserId(this), password.id);
});

Then('the user should have no password credential', async function (this: ScenarioContext) {
  const credentials = await adapterOf(this).users.listCredentials(currentUserId(this));
  assert.ok(!credentials.some((credential) => credential.type === 'password'));
});

Then('deleting the user {string} should fail with {word}', async function (this: ScenarioContext, id: string, name: string) {
  await expectFailure(() => adapterOf(this).users.delete(id), name);
});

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

When('I update the realm with the unknown field {string}', async function (this: ScenarioContext, field: string) {
  this.store('error', await captureError(() => adapterOf(this).realms.update({ [field]: true })));
});
