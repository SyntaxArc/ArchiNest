import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT } from 'jose';
import { Given, Then, When } from '@cucumber/cucumber';
import { BaseError } from '@archinest/core';
import { AuthenticatedUser } from '@archinest/keycloak';
import type { KeycloakClient, KeycloakRealm, KeycloakUserInfo, RealmKey, TokenSet } from '@archinest/keycloak';
import {
  adapterOf,
  createUser,
  currentTokens,
  expectFailure,
  keycloakConfig,
  loginAs,
  newAdapter,
  unreachableConfig,
} from '../support/keycloak-support.js';
import { ContainerManager } from '../support/test-containers.js';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

Given('a configured Keycloak adapter', function (this: ScenarioContext) {
  adapterOf(this);
});

When('I read the realm configuration', async function (this: ScenarioContext) {
  this.store('kc.realm', await adapterOf(this).realms.get());
});

Then('the realm {string} should exist', function (this: ScenarioContext, name: string) {
  assert.equal(this.require<KeycloakRealm>('kc.realm').realm, name);
});

Then('the realm should publish signing keys', async function (this: ScenarioContext) {
  const keys: RealmKey[] = await adapterOf(this).realms.listKeys();
  assert.ok(keys.some((key) => key.algorithm === 'RS256'));
});

Then('the client {string} should be found by its client id', async function (this: ScenarioContext, clientId: string) {
  const client: KeycloakClient = await adapterOf(this).clients.getByClientId(clientId);
  assert.equal(client.clientId, clientId);
});

When('I update the realm display name to {string}', async function (this: ScenarioContext, displayName: string) {
  const adapter = adapterOf(this);
  const original = (await adapter.realms.get()).displayName ?? '';
  this.onCleanup(() => adapter.realms.update({ displayName: original }));
  await adapter.realms.update({ displayName });
});

Then('the realm should have display name {string}', async function (this: ScenarioContext, displayName: string) {
  assert.equal((await adapterOf(this).realms.get()).displayName, displayName);
});

When('I create a user with username {string} and password {string}', async function (this: ScenarioContext, username: string, password: string) {
  this.store('error', await captureError(() => createUser(this, { username, email: `${username}@example.com`, password })));
});

Then('the user creation should succeed', function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
  assert.ok(this.has('kc.userId'));
});

When('I request a token with username {string} and password {string}', async function (this: ScenarioContext, username: string, password: string) {
  this.store('error', await captureError(() => loginAs(this, username, password)));
});

Given('I have a valid token for {string} with password {string}', async function (this: ScenarioContext, username: string, password: string) {
  await loginAs(this, username, password);
});

Given(
  'I have a valid token for {string} with password {string} and scope {string}',
  async function (this: ScenarioContext, username: string, password: string, scope: string) {
    await loginAs(this, username, password, scope);
  },
);

Then('the user token request should succeed', function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
  assert.ok(currentTokens(this).accessToken.length > 0);
});

Then('the token response should contain {string} and {string}', function (this: ScenarioContext, first: string, second: string) {
  const fields: Record<string, keyof TokenSet> = { access_token: 'accessToken', refresh_token: 'refreshToken' };
  const tokens = currentTokens(this);
  for (const name of [first, second]) {
    const key = fields[name];
    assert.ok(key !== undefined, `unsupported token field ${name}`);
    assert.ok(typeof tokens[key] === 'string' && tokens[key].length > 0, `${name} is missing`);
  }
});

When('I refresh the token', async function (this: ScenarioContext) {
  const previous = currentTokens(this);
  this.store('kc.previous', previous);
  this.store('error', await captureError(async () => {
    this.store('kc.tokens', await adapterOf(this).oidc.refreshToken(previous.refreshToken as string));
  }));
});

Then('the token refresh should succeed', function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
  assert.notEqual(currentTokens(this).accessToken, this.require<TokenSet>('kc.previous').accessToken);
});

When('I request user info with the token', async function (this: ScenarioContext) {
  this.store('error', await captureError(async () => {
    this.store('kc.userinfo', await adapterOf(this).oidc.getUserInfo(currentTokens(this).accessToken));
  }));
});

Then('the user info request should succeed', function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
});

Then('the user info should contain {string} and {string}', function (this: ScenarioContext, first: string, second: string) {
  const info = this.require<KeycloakUserInfo>('kc.userinfo');
  assert.ok(first in info && second in info);
  assert.equal(info['preferred_username'], this.require<string>('kc.username'));
});

When('I validate the token', async function (this: ScenarioContext) {
  this.store('error', await captureError(async () => {
    this.store('kc.user', await adapterOf(this).oidc.verifyToken(currentTokens(this).accessToken));
  }));
});

Then('the token validation should succeed', function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
  assert.ok(this.require<AuthenticatedUser>('kc.user') instanceof AuthenticatedUser);
});

Then('the validated user should be named {string}', function (this: ScenarioContext, username: string) {
  assert.equal(this.require<AuthenticatedUser>('kc.user').username, username);
});

Then(
  'an adapter pointing at an unreachable Keycloak reports {string} when validating the token',
  async function (this: ScenarioContext, code: string) {
    const offline = newAdapter(this, unreachableConfig());
    const error = await captureError(() => offline.oidc.verifyToken(currentTokens(this).accessToken));
    assert.ok(error instanceof BaseError);
    assert.equal(error.code, code);
  },
);

async function forgedToken(issuer: string): Promise<string> {
  const { privateKey } = await generateKeyPair('ES256');
  return new SignJWT({ typ: 'Bearer', azp: 'archinest-app' })
    .setProtectedHeader({ alg: 'ES256', kid: 'forged' })
    .setIssuer(issuer)
    .setSubject('forged-subject')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
}

Then('reading the claims of a token signed by an unknown key is mapped to {string}', async function (this: ScenarioContext, code: string) {
  const token = await forgedToken(keycloakConfig().issuer);
  const error = await captureError(() => adapterOf(this).oidc.verifyToken(token));
  assert.ok(error instanceof BaseError);
  assert.equal(error.code, code);
});

Then('reading a token that is not a JWT is mapped to {string}', async function (this: ScenarioContext, code: string) {
  const error = await captureError(() => adapterOf(this).oidc.verifyToken('not-a-jwt'));
  assert.ok(error instanceof BaseError);
  assert.equal(error.code, code);
});

Then('reading a tampered token is mapped to {string}', async function (this: ScenarioContext, code: string) {
  const username = `tamper${Date.now().toString(36)}`;
  await createUser(this, { username, password: 'Pass-123a' });
  const tokens = await loginAs(this, username, 'Pass-123a');
  const error = await captureError(() => adapterOf(this).oidc.verifyToken(`${tokens.accessToken.slice(0, -4)}AAAA`));
  assert.ok(error instanceof BaseError);
  assert.equal(error.code, code);
});

Then(
  'an adapter expecting EXPECTED_ISSUER {string} rejects the access token',
  async function (this: ScenarioContext, issuer: string) {
    const strict = newAdapter(this, { EXPECTED_ISSUER: issuer });
    await expectFailure(() => strict.oidc.verifyToken(currentTokens(this).accessToken), 'KeycloakInvalidTokenError');
  },
);

Then(
  'an adapter expecting EXPECTED_AUDIENCE {string} rejects the access token',
  async function (this: ScenarioContext, audience: string) {
    const strict = newAdapter(this, { EXPECTED_AUDIENCE: audience });
    await expectFailure(() => strict.oidc.verifyToken(currentTokens(this).accessToken), 'KeycloakInvalidTokenError');
  },
);

Then('an adapter expecting the issuer of the token accepts the access token', async function (this: ScenarioContext) {
  const issuer = keycloakConfig().issuer;
  const strict = newAdapter(this, { EXPECTED_ISSUER: issuer });
  assert.ok((await strict.oidc.verifyToken(currentTokens(this).accessToken)) instanceof AuthenticatedUser);
});

Then(
  'an adapter expecting EXPECTED_AUDIENCE {string} accepts the access token',
  async function (this: ScenarioContext, audience: string) {
    const strict = newAdapter(this, { EXPECTED_AUDIENCE: audience });
    assert.ok((await strict.oidc.verifyToken(currentTokens(this).accessToken)) instanceof AuthenticatedUser);
  },
);

Then('the refresh token is rejected as a bearer token', async function (this: ScenarioContext) {
  const refresh = currentTokens(this).refreshToken as string;
  await expectFailure(() => adapterOf(this).oidc.verifyToken(refresh), 'KeycloakInvalidTokenError');
});

Then('the ID token is rejected as a bearer token', async function (this: ScenarioContext) {
  const tokens = await loginAs(this, this.require<string>('kc.username'), this.require<string>('kc.password'), 'openid');
  assert.ok(tokens.idToken !== undefined);
  await expectFailure(() => adapterOf(this).oidc.verifyToken(tokens.idToken as string), 'KeycloakInvalidTokenError');
});

When('I log out with the refresh token', async function (this: ScenarioContext) {
  await adapterOf(this).oidc.logout(currentTokens(this).refreshToken as string);
});

Then('the local validation of the token should still succeed', async function (this: ScenarioContext) {
  assert.ok((await adapterOf(this).oidc.verifyToken(currentTokens(this).accessToken)) instanceof AuthenticatedUser);
});

Then('the remote validation of the token should fail with {word}', async function (this: ScenarioContext, name: string) {
  await expectFailure(() => adapterOf(this).oidc.verifyToken(currentTokens(this).accessToken, { remote: true }), name);
});

Then('refreshing the logged out token should fail with {word}', async function (this: ScenarioContext, name: string) {
  await expectFailure(() => adapterOf(this).oidc.refreshToken(currentTokens(this).refreshToken as string), name);
});

Then('the introspection of the token should be inactive', async function (this: ScenarioContext) {
  assert.equal((await adapterOf(this).oidc.introspectToken(currentTokens(this).accessToken)).active, false);
});

When('I request a client credentials token', async function (this: ScenarioContext) {
  const tokens = await adapterOf(this).oidc.getClientCredentialsToken();
  this.store('kc.tokens', tokens);
  this.store('kc.user', await adapterOf(this).oidc.verifyToken(tokens.accessToken));
});

Then('the client credentials token should belong to {string}', function (this: ScenarioContext, username: string) {
  assert.equal(this.require<AuthenticatedUser>('kc.user').username, username);
});

Then('the health check should report {string} with the issuer of the realm', async function (this: ScenarioContext, status: string) {
  const health = await adapterOf(this).check();
  assert.equal(health.status, status);
  assert.equal(health.issuer, `${ContainerManager.get('keycloak').serverUrl}/realms/archinest`);
});

Then('an adapter pointing at an unreachable Keycloak reports health {string}', async function (this: ScenarioContext, status: string) {
  const health = await newAdapter(this, unreachableConfig()).check();
  assert.equal(health.status, status);
  assert.ok((health.error ?? '').startsWith('KEYCLOAK_UNAVAILABLE'));
});

Then('the discovery document and the JWKS should be published', async function (this: ScenarioContext) {
  const adapter = adapterOf(this);
  assert.equal(typeof (await adapter.oidc.getWellKnownConfiguration())['jwks_uri'], 'string');
  assert.ok((await adapter.oidc.getJwks()).keys.length > 0);
});

Then('an adapter using the master admin user and password can read the realm', async function (this: ScenarioContext) {
  const adapter = newAdapter(this, {
    ADMIN_REALM: 'master',
    ADMIN_CLIENT_ID: 'admin-cli',
    ADMIN_CLIENT_SECRET: '',
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'admin',
  });
  assert.equal((await adapter.realms.get()).realm, 'archinest');
});

Then(
  'an adapter with a wrong admin secret fails with code {string} and status {int}',
  async function (this: ScenarioContext, code: string, status: number) {
    const error = await captureError(() => newAdapter(this, { ADMIN_CLIENT_SECRET: 'wrong' }).realms.get());
    assert.ok(error instanceof BaseError);
    assert.equal(error.code, code);
    assert.equal(error.httpStatus, status);
  },
);
