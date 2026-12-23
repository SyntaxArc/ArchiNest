import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { captureError } from '../test_helpers.js';
import { adapterOf, currentUserId, expectFailure, ignoringErrors } from './keycloak_adapter_steps.js';
import type { ScenarioContext } from '../scenario_context.js';

Then('the users are counted and filtered, and the user {string} has credentials, no consents and no unmanaged attributes', async function (this: ScenarioContext, username: string) {
  const { users } = adapterOf(this);
  const id = currentUserId(this);
  assert.ok((await users.count()) >= 1);
  assert.equal(await users.count({ username, exact: true }), 1);
  assert.deepEqual((await users.search({ username, exact: true })).map((user) => user.id), [id]);
  const credentials = await users.listCredentials(id);
  assert.deepEqual(credentials.map((credential) => credential.type), ['password']);
  await users.moveCredentialToFirst(id, credentials[0]?.id ?? '');
  assert.ok(Array.isArray(await users.listConfiguredCredentialTypes(id)));
  assert.deepEqual(await users.listConsents(id), []);
  assert.deepEqual(await users.getUnmanagedAttributes(id), {});
});

When('I add user {string} to a new group {string}', async function (this: ScenarioContext, _username: string, group: string) {
  const { groups } = adapterOf(this);
  const id = await groups.create(group);
  this.onCleanup(ignoringErrors(() => groups.delete(id)));
  await groups.addUser(currentUserId(this), id);
});

Then('the user {string} lists and counts the group {string}', async function (this: ScenarioContext, _username: string, group: string) {
  const adapter = adapterOf(this);
  const listed = await adapter.groups.listForUser(currentUserId(this));
  assert.ok(listed.some((item) => item.name === group));
  assert.equal(await adapter.users.countGroups(currentUserId(this)), listed.length);
});

When('I link user {string} to the identity provider {string} as {string}', async function (this: ScenarioContext, _username: string, alias: string, external: string) {
  const adapter = adapterOf(this);
  await adapter.identityProviders.create({
    alias,
    providerId: 'oidc',
    enabled: true,
    config: {
      clientId: 'external',
      clientSecret: 'secret',
      authorizationUrl: 'https://idp.example.com/auth',
      tokenUrl: 'https://idp.example.com/token',
    },
  });
  this.onCleanup(ignoringErrors(() => adapter.identityProviders.delete(alias)));
  await adapter.users.addFederatedIdentity(currentUserId(this), alias, {
    identityProvider: alias,
    userId: `ext-${external}`,
    userName: external,
  });
});

Then('the user {string} lists the link to {string} and removes it', async function (this: ScenarioContext, _username: string, alias: string) {
  const { users } = adapterOf(this);
  const id = currentUserId(this);
  assert.ok((await users.listFederatedIdentities(id)).some((link) => link.identityProvider === alias));
  await users.removeFederatedIdentity(id, alias);
  assert.deepEqual(await users.listFederatedIdentities(id), []);
});

Then('the user {string} with password {string} has a session, can be impersonated and the user profile is readable', async function (this: ScenarioContext, username: string, password: string) {
  const adapter = adapterOf(this);
  const id = currentUserId(this);
  await adapter.oidc.getToken(username, password);
  const sessions = await adapter.sessions.listForUser(id);
  assert.equal(sessions[0]?.username, username);
  const application = await adapter.clients.getByClientId('archinest-app');
  assert.deepEqual(await adapter.users.listOfflineSessions(id, application.id), []);
  assert.ok((await adapter.users.impersonate(id)).redirect);
  assert.ok((await adapter.users.getProfileConfig()).attributes.length > 0);
  assert.equal(typeof (await adapter.users.getProfileMetadata()), 'object');
});

Then('the email actions for user {string} reach Keycloak and report the missing SMTP setup', async function (this: ScenarioContext, _username: string) {
  const { requiredActions } = adapterOf(this);
  const id = currentUserId(this);
  for (const operation of [
    () => requiredActions.executeActionsEmail(id, ['UPDATE_PASSWORD']),
    () => requiredActions.sendVerifyEmail(id),
    () => requiredActions.sendPasswordResetEmail(id),
  ]) {
    const error = await captureError(operation);
    if (error !== undefined) {
      assert.ok(error instanceof Error && ['KeycloakInternalError', 'KeycloakBadRequestError'].includes(error.constructor.name));
    }
  }
});

Then('deleting the user {string} should fail with {word}', async function (this: ScenarioContext, id: string, name: string) {
  await expectFailure(() => adapterOf(this).users.delete(id), name);
});
