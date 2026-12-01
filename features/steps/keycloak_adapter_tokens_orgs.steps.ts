import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import type { AuthenticatedUser } from '@archinest/keycloak';
import { adapterOf, currentTokens, currentUserId, expectFailure } from '../support/keycloak-support.js';
import type { ScenarioContext } from '../support/world.js';

function validated(world: ScenarioContext): AuthenticatedUser {
  return world.require<AuthenticatedUser>('kc.user');
}

function list(csv: string): string[] {
  return csv.split(',').map((item) => item.trim());
}

Then('the introspection of the token should be active for {string}', async function (this: ScenarioContext, username: string) {
  const introspection = await adapterOf(this).oidc.introspectToken(currentTokens(this).accessToken);
  assert.equal(introspection.active, true);
  assert.equal(introspection.username, username);
  assert.equal(introspection.clientId, 'archinest-app');
  assert.ok((introspection.exp ?? 0) > Math.floor(Date.now() / 1000));
});

Then('the introspection of the garbage token {string} should be inactive', async function (this: ScenarioContext, token: string) {
  assert.equal((await adapterOf(this).oidc.introspectToken(token)).active, false);
});

When('I revoke the refresh token', async function (this: ScenarioContext) {
  await adapterOf(this).oidc.revokeToken(currentTokens(this).refreshToken as string, 'refresh_token');
});

Then('refreshing the revoked token should fail with {word}', async function (this: ScenarioContext, name: string) {
  await expectFailure(() => adapterOf(this).oidc.refreshToken(currentTokens(this).refreshToken as string), name);
});

Then(
  'the validated user should expose the identity {string} and the email {string}',
  function (this: ScenarioContext, username: string, email: string) {
    assert.equal(validated(this).username, username);
    assert.equal(validated(this).email, email);
    assert.equal(validated(this).givenName, 'Test');
  },
);

Then('the validated user should have a session id and an expiry in the future', function (this: ScenarioContext) {
  assert.ok((validated(this).sessionId ?? '').length > 0);
  assert.ok((validated(this).expiresAt ?? 0) > Math.floor(Date.now() / 1000));
});

Then('the validated user actor id should equal the subject of the user', function (this: ScenarioContext) {
  assert.equal(validated(this).actorId, currentUserId(this));
  assert.equal(validated(this).sub, currentUserId(this));
});

Then('the validated user should have the realm role {string}', function (this: ScenarioContext, role: string) {
  assert.equal(validated(this).hasRealmRole(role), true);
});

Then('the validated user should not have the realm role {string}', function (this: ScenarioContext, role: string) {
  assert.equal(validated(this).hasRealmRole(role), false);
});

Then('the validated user should have the client role {string} of {string}', function (this: ScenarioContext, role: string, clientId: string) {
  assert.equal(validated(this).hasClientRole(clientId, role), true);
});

Then('the validated user should have any of the roles {string}', function (this: ScenarioContext, roles: string) {
  assert.equal(validated(this).hasAnyRole(list(roles)), true);
});

Then(
  'the validated user should have all of the roles {string} for the client {string}',
  function (this: ScenarioContext, roles: string, clientId: string) {
    assert.equal(validated(this).hasAllRoles(list(roles), clientId), true);
  },
);

Then('the validated user should not have all of the roles {string}', function (this: ScenarioContext, roles: string) {
  assert.equal(validated(this).hasAllRoles(list(roles)), false);
});

Then('the validated user should have the scope {string}', function (this: ScenarioContext, scope: string) {
  assert.equal(validated(this).hasScope(scope), true);
});

Then('assigning the unknown realm role {string} should fail with {word}', async function (this: ScenarioContext, role: string, name: string) {
  await expectFailure(() => adapterOf(this).roleMappings.assignRealmRoles(currentUserId(this), [role]), name);
});

Then('listing realm roles with the search {string} should return only {string}', async function (this: ScenarioContext, term: string, role: string) {
  const roles = await adapterOf(this).roles.listRealm(term);
  assert.deepEqual(roles.map((candidate) => candidate.name), [role]);
});

Then('listing realm roles should include {string} and {string}', async function (this: ScenarioContext, first: string, second: string) {
  const names = (await adapterOf(this).roles.listRealm()).map((role) => role.name);
  assert.ok(names.includes(first) && names.includes(second));
});

Then('reading the realm role {string} should fail with {word}', async function (this: ScenarioContext, role: string, name: string) {
  await expectFailure(() => adapterOf(this).roles.getRealm(role), name);
});

When('I delete the user', async function (this: ScenarioContext) {
  await adapterOf(this).users.delete(currentUserId(this));
});

Then('reading the deleted user should fail with {word}', async function (this: ScenarioContext, name: string) {
  await expectFailure(() => adapterOf(this).users.get(currentUserId(this)), name);
});

Then('the adapter should expose no organizations resource', function (this: ScenarioContext) {
  assert.equal('organizations' in adapterOf(this), false);
});

Then('the access token should carry no organization claim', async function (this: ScenarioContext) {
  const user = await adapterOf(this).oidc.verifyToken(currentTokens(this).accessToken);
  assert.equal('organization' in user.claims, false);
});
