import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { BaseError } from '@archinest/core';
import type { TokenSet } from '@archinest/keycloak';
import { adapterOf, currentTokens, currentUserId, expectFailure } from '../support/keycloak-support.js';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

function csv(value: string): string[] {
  return value === '' ? [] : value.split(',');
}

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

Then('the realm should publish an active RS256 signing key', async function (this: ScenarioContext) {
  const keys = await adapterOf(this).realms.listKeys();
  assert.ok(keys.some((key) => key.algorithm === 'RS256' && key.status === 'ACTIVE'));
});

When('I fail to log in as {string} with the password {string}', async function (this: ScenarioContext, username: string, password: string) {
  await expectFailure(() => adapterOf(this).oidc.getToken(username, password), 'KeycloakInvalidCredentialsError');
});

Then('the brute force status of the user should report at least {int} failure', async function (this: ScenarioContext, count: number) {
  assert.ok((await adapterOf(this).attackDetection.getStatus(currentUserId(this))).numFailures >= count);
});

When('I clear the brute force status of the user', async function (this: ScenarioContext) {
  await adapterOf(this).attackDetection.clear(currentUserId(this));
});

Then('the brute force status of the user should report {int} failures', async function (this: ScenarioContext, count: number) {
  assert.equal((await adapterOf(this).attackDetection.getStatus(currentUserId(this))).numFailures, count);
});

When('I exchange the token for the audience {string}', async function (this: ScenarioContext, audience: string) {
  this.store('kc.exchanged', await adapterOf(this).oidc.exchangeToken(currentTokens(this).accessToken, { audience }));
});

Then('the exchanged token should be issued for the audience {string}', async function (this: ScenarioContext, audience: string) {
  const exchanged = this.require<TokenSet>('kc.exchanged');
  const claims = (await adapterOf(this).oidc.verifyToken(exchanged.accessToken)).claims;
  assert.ok([claims['aud']].flat().includes(audience));
  assert.equal(exchanged.issuedTokenType, 'urn:ietf:params:oauth:token-type:access_token');
});

Then('exchanging the token for the audience {string} should fail with {word}', async function (this: ScenarioContext, audience: string, name: string) {
  await expectFailure(() => adapterOf(this).oidc.exchangeToken(currentTokens(this).accessToken, { audience }), name);
});

Then('exchanging the authorization code {string} for tokens should fail with {word}', async function (this: ScenarioContext, code: string, name: string) {
  await expectFailure(() => adapterOf(this).oidc.getTokenFromCode(code, 'http://localhost/callback'), name);
});

When('I request a client credentials token with the scope {string}', async function (this: ScenarioContext, scope: string) {
  this.store('kc.tokens', await adapterOf(this).oidc.getClientCredentialsToken({ scope }));
});

Then('the client credentials response should list the scope {string}', function (this: ScenarioContext, scope: string) {
  assert.ok((currentTokens(this).scope ?? '').split(' ').includes(scope));
});

Then('revoking the access token of the client succeeds', async function (this: ScenarioContext) {
  assert.equal(await captureError(() => adapterOf(this).oidc.revokeToken(currentTokens(this).accessToken)), undefined);
});

When('I set the required actions of the user to {string}', async function (this: ScenarioContext, actions: string) {
  await adapterOf(this).requiredActions.setForUser(currentUserId(this), csv(actions));
});

When('I add the required actions {string} to the user', async function (this: ScenarioContext, actions: string) {
  await adapterOf(this).requiredActions.addForUser(currentUserId(this), csv(actions));
});

When('I clear the required actions of the user', async function (this: ScenarioContext) {
  await adapterOf(this).requiredActions.setForUser(currentUserId(this), []);
});

Then('the user should have exactly the required actions {string}', async function (this: ScenarioContext, actions: string) {
  const user = await adapterOf(this).users.get(currentUserId(this));
  assert.deepEqual([...(user.requiredActions ?? [])].sort(), csv(actions).sort());
});

Then('the required action providers should include {string}', async function (this: ScenarioContext, alias: string) {
  assert.ok((await adapterOf(this).requiredActions.listProviders()).some((provider) => provider.alias === alias));
});

When('I update the required action provider {string} to enabled and not default', async function (this: ScenarioContext, alias: string) {
  await adapterOf(this).requiredActions.updateProvider(alias, { enabled: true, defaultAction: false });
});

Then('sending a password reset email should fail with a server side error', async function (this: ScenarioContext) {
  const error = await captureError(() => adapterOf(this).requiredActions.sendPasswordResetEmail(currentUserId(this)));
  assert.ok(error instanceof BaseError);
  assert.ok(error.httpStatus >= 400);
});

Then('sending a verify email should fail with a server side error', async function (this: ScenarioContext) {
  const error = await captureError(() => adapterOf(this).requiredActions.sendVerifyEmail(currentUserId(this)));
  assert.ok(error instanceof BaseError);
  assert.ok(error.httpStatus >= 400);
});
