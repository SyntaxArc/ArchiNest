import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import type { KeycloakUser } from '@archinest/keycloak';
import {
  adapterOf,
  createUser,
  currentTokens,
  currentUserId,
  expectFailure,
  ignoringErrors,
  loginAs,
} from '../support/keycloak-support.js';
import type { ScenarioContext } from '../support/world.js';

When('I create a user with username {string} and email {string}', async function (this: ScenarioContext, username: string, email: string) {
  await createUser(this, { username, email, firstName: 'Bob', lastName: 'Builder' });
});

When('I retrieve the user by id', async function (this: ScenarioContext) {
  this.store('kc.byId', await adapterOf(this).users.get(currentUserId(this)));
});

When('I retrieve the user by username {string}', async function (this: ScenarioContext, username: string) {
  this.store('kc.byUsername', await adapterOf(this).users.getByUsername(username));
});

Then('the retrieved users should match the created user', function (this: ScenarioContext) {
  const byId = this.require<KeycloakUser>('kc.byId');
  assert.equal(byId.id, currentUserId(this));
  assert.equal(byId.username, this.require<string>('kc.username'));
  assert.equal(this.require<KeycloakUser>('kc.byUsername').id, byId.id);
});

Then('retrieving the username {string} should fail with {word}', async function (this: ScenarioContext, username: string, name: string) {
  await expectFailure(() => adapterOf(this).users.getByUsername(username), name);
});

Then('the user should be retrievable by the email {string}', async function (this: ScenarioContext, email: string) {
  assert.equal((await adapterOf(this).users.getByEmail(email)).id, currentUserId(this));
});

Then('retrieving the email {string} should fail with {word}', async function (this: ScenarioContext, email: string, name: string) {
  await expectFailure(() => adapterOf(this).users.getByEmail(email), name);
});

When('I create the realm role {string} with description {string}', async function (this: ScenarioContext, role: string, description: string) {
  const adapter = adapterOf(this);
  await adapter.roles.createRealm({ name: role, description });
  this.onCleanup(ignoringErrors(() => adapter.roles.deleteRealm(role)));
});

When('I assign the realm role {string} to the user', async function (this: ScenarioContext, role: string) {
  await adapterOf(this).roleMappings.assignRealmRoles(currentUserId(this), [role]);
});

When('I unassign the realm role {string} from the user', async function (this: ScenarioContext, role: string) {
  await adapterOf(this).roleMappings.unassignRealmRoles(currentUserId(this), [role]);
});

Then('the realm role {string} should have description {string}', async function (this: ScenarioContext, role: string, description: string) {
  assert.equal((await adapterOf(this).roles.getRealm(role)).description, description);
});

Then('the user should have the realm role {string}', async function (this: ScenarioContext, role: string) {
  assert.ok((await adapterOf(this).roleMappings.getForUser(currentUserId(this))).realmRoles.includes(role));
});

Then('the user should not have the realm role {string}', async function (this: ScenarioContext, role: string) {
  assert.ok(!(await adapterOf(this).roleMappings.getForUser(currentUserId(this))).realmRoles.includes(role));
});

Then('the token of the user should carry the realm role {string}', async function (this: ScenarioContext, role: string) {
  const tokens = await loginAs(this, this.require<string>('kc.username'), this.require<string>('kc.password'));
  assert.ok((await adapterOf(this).oidc.verifyToken(tokens.accessToken)).hasRealmRole(role));
});

Then('creating the realm role {string} again should fail with {word}', async function (this: ScenarioContext, role: string, name: string) {
  await expectFailure(() => adapterOf(this).roles.createRealm({ name: role }), name);
});

Then('deleting the realm role {string} should leave it not found', async function (this: ScenarioContext, role: string) {
  const adapter = adapterOf(this);
  await adapter.roles.deleteRealm(role);
  await expectFailure(() => adapter.roles.getRealm(role), 'KeycloakResourceNotFoundError');
});

When('I create the client role {string} in the client {string}', async function (this: ScenarioContext, role: string, clientId: string) {
  const adapter = adapterOf(this);
  await adapter.roles.createClient(clientId, { name: role });
  this.onCleanup(ignoringErrors(() => adapter.roles.deleteClient(clientId, role)));
});

When('I assign the client role {string} of {string} to the user', async function (this: ScenarioContext, role: string, clientId: string) {
  await adapterOf(this).roleMappings.assignClientRoles(currentUserId(this), clientId, [role]);
});

When('I unassign the client role {string} of {string} from the user', async function (this: ScenarioContext, role: string, clientId: string) {
  await adapterOf(this).roleMappings.unassignClientRoles(currentUserId(this), clientId, [role]);
});

Then('the client {string} should list the role {string}', async function (this: ScenarioContext, clientId: string, role: string) {
  assert.ok((await adapterOf(this).roles.listClient(clientId)).some((candidate) => candidate.name === role));
});

Then('the token of the user should carry the client role {string} of {string}', async function (this: ScenarioContext, role: string, clientId: string) {
  const tokens = await loginAs(this, this.require<string>('kc.username'), this.require<string>('kc.password'));
  assert.ok((await adapterOf(this).oidc.verifyToken(tokens.accessToken)).hasClientRole(clientId, role));
});

Then('the user should have no client roles for {string}', async function (this: ScenarioContext, clientId: string) {
  const mappings = await adapterOf(this).roleMappings.getForUser(currentUserId(this));
  assert.deepEqual(mappings.clientRoles[clientId] ?? [], []);
});

Then('listing the roles of the client {string} should fail with {word}', async function (this: ScenarioContext, clientId: string, name: string) {
  await expectFailure(() => adapterOf(this).roles.listClient(clientId), name);
});

When('I search users with {string}', async function (this: ScenarioContext, term: string) {
  this.store('kc.found', await adapterOf(this).users.search({ search: term }));
});

Then('the search results should contain the user', function (this: ScenarioContext) {
  assert.ok(this.require<KeycloakUser[]>('kc.found').some((user) => user.id === currentUserId(this)));
});

Then('counting users with exact username {string} should return {int}', async function (this: ScenarioContext, username: string, count: number) {
  assert.equal(await adapterOf(this).users.count({ username, exact: true }), count);
});

Then('searching users with exact username {string} should return nothing', async function (this: ScenarioContext, username: string) {
  assert.deepEqual(await adapterOf(this).users.search({ username, exact: true }), []);
});

When('I update the user first name to {string} and attribute team to {string}', async function (this: ScenarioContext, firstName: string, team: string) {
  await adapterOf(this).users.update(currentUserId(this), { firstName, attributes: { team: [team] } });
});

Then('the user first name should be {string}', async function (this: ScenarioContext, firstName: string) {
  assert.equal((await adapterOf(this).users.get(currentUserId(this))).firstName, firstName);
});

Then('the user attribute team should be {string}', async function (this: ScenarioContext, team: string) {
  assert.deepEqual((await adapterOf(this).users.get(currentUserId(this))).attributes?.['team'], [team]);
});

Then('creating another user with the username {string} should fail with {word}', async function (this: ScenarioContext, username: string, name: string) {
  await expectFailure(() => adapterOf(this).users.create({ username }), name);
});

When('I set the password of the user to {string}', async function (this: ScenarioContext, password: string) {
  await adapterOf(this).users.setPassword(currentUserId(this), password);
});

When('I disable the user', async function (this: ScenarioContext) {
  await adapterOf(this).users.disable(currentUserId(this));
});

When('I enable the user', async function (this: ScenarioContext) {
  await adapterOf(this).users.enable(currentUserId(this));
});

When('I reset the password of the user to the temporary {string}', async function (this: ScenarioContext, password: string) {
  await adapterOf(this).users.resetPassword(currentUserId(this), password);
});

Then('logging in with the password {string} should succeed', async function (this: ScenarioContext, password: string) {
  const tokens = await loginAs(this, this.require<string>('kc.username'), password);
  assert.ok(tokens.accessToken.length > 0);
});

Then('logging in with the password {string} should fail with {word}', async function (this: ScenarioContext, password: string, name: string) {
  await expectFailure(() => adapterOf(this).oidc.getToken(this.require<string>('kc.username'), password), name);
});

Then('the user should have a password credential', async function (this: ScenarioContext) {
  const credentials = await adapterOf(this).users.listCredentials(currentUserId(this));
  assert.ok(credentials.some((credential) => credential.type === 'password'));
});

Then('the user should have an active session', async function (this: ScenarioContext) {
  assert.ok((await adapterOf(this).sessions.listForUser(currentUserId(this))).length >= 1);
});

Then('the client {string} should list the session of the user', async function (this: ScenarioContext, clientId: string) {
  const sessions = await adapterOf(this).sessions.listForClient(clientId);
  assert.ok(sessions.some((session) => session.userId === currentUserId(this)));
});

When('I delete the session of the token', async function (this: ScenarioContext) {
  const user = await adapterOf(this).oidc.verifyToken(currentTokens(this).accessToken);
  assert.ok(user.sessionId !== undefined);
  await adapterOf(this).sessions.delete(user.sessionId);
});

When('I log in again with password {string} and end every session of the user', async function (this: ScenarioContext, password: string) {
  await loginAs(this, this.require<string>('kc.username'), password);
  await adapterOf(this).sessions.logoutUser(currentUserId(this));
});

Then('the user should have no sessions', async function (this: ScenarioContext) {
  assert.deepEqual(await adapterOf(this).sessions.listForUser(currentUserId(this)), []);
});
