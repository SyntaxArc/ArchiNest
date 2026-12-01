import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { KeycloakMock, KeycloakModule } from '@archinest/keycloak';
import type { IssueTokenOptions, TokenSet } from '@archinest/keycloak';
import { startGuardedApp } from '../support/keycloak-guards-app.js';
import { adapterOf, currentTokens, currentUserId, expectFailure } from '../support/keycloak-support.js';
import type { ScenarioContext } from '../support/world.js';

function mockOf(world: ScenarioContext): KeycloakMock {
  return world.require<KeycloakMock>('kc.mock');
}

function bearer(accessToken: string): TokenSet {
  return { accessToken, tokenType: 'Bearer', expiresIn: 300 };
}

const DEFECTS: Record<string, IssueTokenOptions> = {
  expired: { sub: 'user-1', expiresInSeconds: -10 },
  'foreign-issuer': { sub: 'user-1', issuer: 'http://elsewhere/realms/other' },
  'wrong-type': { sub: 'user-1', type: 'Refresh' },
  'no-subject': { omitSubject: true },
};

Given('a configured Keycloak mock', function (this: ScenarioContext) {
  const mock = new KeycloakMock({ realm: 'archinest', clientId: 'archinest-app' });
  this.store('kc.mock', mock);
  this.store('kc.adapter', mock);
});

Then('refreshing the previous refresh token should fail with {word}', async function (this: ScenarioContext, name: string) {
  const previous = this.require<TokenSet>('kc.previous');
  await expectFailure(() => adapterOf(this).oidc.refreshToken(previous.refreshToken as string), name);
});

When('I send the password reset email and the verify email', async function (this: ScenarioContext) {
  const { requiredActions } = adapterOf(this);
  await requiredActions.sendPasswordResetEmail(currentUserId(this));
  await requiredActions.sendVerifyEmail(currentUserId(this));
});

Then('the mock should have recorded the email kinds {string}', function (this: ScenarioContext, kinds: string) {
  assert.deepEqual(mockOf(this).sentEmails.map((email) => email.kind), kinds.split(','));
});

Then('the mock health should be {string}', async function (this: ScenarioContext, status: string) {
  assert.equal((await mockOf(this).check()).status, status);
});

When('I mark the mock unhealthy', function (this: ScenarioContext) {
  mockOf(this).setHealthy(false);
});

When('I reset the mock', function (this: ScenarioContext) {
  mockOf(this).reset();
});

Then('the mock should have no users', async function (this: ScenarioContext) {
  assert.equal(await mockOf(this).users.count(), 0);
});

Given('a mock access token with the defect {string}', async function (this: ScenarioContext, defect: string) {
  const options = DEFECTS[defect];
  assert.ok(options !== undefined, `unknown defect ${defect}`);
  this.store('kc.tokens', bearer(await mockOf(this).issueToken(options)));
});

Given('a mock access token for the audience {string}', async function (this: ScenarioContext, audience: string) {
  this.store('kc.tokens', bearer(await mockOf(this).issueToken({ sub: 'user-1', audience })));
});

Given(
  'a mock access token with the realm roles {string}, the client roles {string} and the scopes {string}',
  async function (this: ScenarioContext, realmRoles: string, clientRoles: string, scopes: string) {
    const mock = mockOf(this);
    const token = await mock.issueToken({
      sub: 'user-1',
      realmRoles: realmRoles.split(','),
      clientRoles: { [mock.clientId]: clientRoles.split(',') },
      scopes: scopes.split(','),
    });
    this.store('kc.tokens', bearer(token));
  },
);

Then('validating the token for the audience {string} should succeed', async function (this: ScenarioContext, audience: string) {
  const user = await adapterOf(this).oidc.verifyToken(currentTokens(this).accessToken, { audience });
  assert.equal(user.sub, 'user-1');
});

Then('validating the token for the audience {string} should fail with {word}', async function (this: ScenarioContext, audience: string, name: string) {
  await expectFailure(() => adapterOf(this).oidc.verifyToken(currentTokens(this).accessToken, { audience }), name);
});

Given('a Nest application protected by the Keycloak mock guards', async function (this: ScenarioContext) {
  await startGuardedApp(this, KeycloakModule.forTesting({ mock: mockOf(this), registerGuards: true }));
});
