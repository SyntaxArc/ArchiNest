import assert from 'node:assert/strict';
import { BaseError, KeycloakConfigSection } from '@archinest/core';
import { AuthenticatedUser, KeycloakAdapter, KeycloakMock } from '@archinest/keycloak';
import type { CreateUserInput, IssueTokenOptions, KeycloakClient, KeycloakPort, KeycloakRealm, KeycloakUser, KeycloakUserInfo, RealmKey, TokenSet } from '@archinest/keycloak';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import type { JWK } from 'jose';
import { Given, Then, When } from '@cucumber/cucumber';
import { ContainerManager, KeycloakTestContainer } from '../test_containers.js';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';
import { FakeKeycloakServer } from '../test_servers.js';

export const REALM = KeycloakTestContainer.realm;

export function keycloakUrl(via: string): string {
  if (via === 'envoy') return ContainerManager.get('envoy').passthroughUrl;
  assert.equal(via, 'direct', `unsupported via ${via}`);
  return ContainerManager.get('keycloak').serverUrl;
}

export function viaOf(world: ScenarioContext): string {
  return world.has('kc.via') ? world.require<string>('kc.via') : 'direct';
}

type Settings<T> = Partial<Omit<T, 'validate' | 'resolve'>>;

export type KeycloakOverrides = Partial<Omit<KeycloakConfigSection, 'ADMIN' | 'TOKEN_VALIDATION' | 'validate' | 'resolve'>> & {
  ADMIN?: Settings<KeycloakConfigSection['ADMIN']>;
  TOKEN_VALIDATION?: Settings<KeycloakConfigSection['TOKEN_VALIDATION']>;
};

export function configOf(world: ScenarioContext, overrides: KeycloakOverrides = {}): KeycloakConfigSection {
  return keycloakConfig(overrides, viaOf(world));
}

export function keycloakConfig(overrides: KeycloakOverrides = {}, via = 'direct'): KeycloakConfigSection {
  const { ADMIN, TOKEN_VALIDATION, ...settings } = overrides;
  const config = new KeycloakConfigSection();
  config.SERVER_URL = keycloakUrl(via);
  if (settings.SERVER_URL === undefined) {
    config.TOKEN_VALIDATION.EXPECTED_ISSUER = KeycloakTestContainer.issuerOf(settings.REALM_NAME ?? REALM);
  }
  config.REALM_NAME = REALM;
  config.CLIENT_ID = 'archinest-app';
  config.CLIENT_SECRET_KEY = 'app-secret';
  Object.assign(config.ADMIN, {
    IS_ENABLED: true,
    REALM_NAME: REALM,
    CLIENT_ID: 'archinest-admin',
    CLIENT_SECRET_KEY: 'admin-secret',
    ...ADMIN,
  });
  Object.assign(config.TOKEN_VALIDATION, TOKEN_VALIDATION);
  config.MAX_RETRIES = 0;
  config.TIMEOUT = 20;
  return Object.assign(config, settings);
}

export function newAdapter(world: ScenarioContext, overrides: KeycloakOverrides = {}): KeycloakAdapter {
  const adapter = new KeycloakAdapter(configOf(world, overrides));
  world.onCleanup(() => adapter.onModuleDestroy());
  return adapter;
}

export function adapterOf(world: ScenarioContext): KeycloakPort {
  if (!world.has('kc.adapter')) world.store('kc.adapter', newAdapter(world));
  return world.require<KeycloakPort>('kc.adapter');
}

export async function createUser(world: ScenarioContext, input: CreateUserInput): Promise<string> {
  const adapter = adapterOf(world);
  const id = await adapter.users.create({
    email: `${input.username}@example.com`,
    firstName: 'Test',
    lastName: 'User',
    ...input,
  });
  world.onCleanup(async () => {
    await captureError(() => adapter.users.delete(id));
  });
  world.store('kc.userId', id);
  world.store('kc.username', input.username);
  if (input.password !== undefined) world.store('kc.password', input.password);
  return id;
}

export async function loginAs(world: ScenarioContext, username: string, password: string, scope?: string): Promise<TokenSet> {
  const tokens = await adapterOf(world).oidc.getToken(username, password, scope === undefined ? {} : { scope });
  world.store('kc.tokens', tokens);
  return tokens;
}

export function currentTokens(world: ScenarioContext): TokenSet {
  return world.require<TokenSet>('kc.tokens');
}

export function currentUserId(world: ScenarioContext): string {
  return world.require<string>('kc.userId');
}

export function unreachableConfig(): KeycloakConfigSection {
  return keycloakConfig({ SERVER_URL: 'http://localhost:9', TIMEOUT: 2, MAX_RETRIES: 0 });
}

export async function expectFailure(action: () => unknown, name: string): Promise<void> {
  const error = await captureError(action);
  if (!(error instanceof Error)) throw new Error(`expected ${name} but the operation succeeded`);
  if (error.constructor.name !== name) throw new Error(`expected ${name} but received ${error.constructor.name}: ${error.message}`);
}

export function ignoringErrors(action: () => Promise<unknown>): () => Promise<void> {
  return async () => {
    await captureError(action);
  };
}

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
    const strict = newAdapter(this, { TOKEN_VALIDATION: { EXPECTED_ISSUER: issuer } });
    await expectFailure(() => strict.oidc.verifyToken(currentTokens(this).accessToken), 'KeycloakInvalidTokenError');
  },
);

Then(
  'an adapter expecting EXPECTED_AUDIENCE {string} rejects the access token',
  async function (this: ScenarioContext, audience: string) {
    const strict = newAdapter(this, { TOKEN_VALIDATION: { EXPECTED_AUDIENCE: audience } });
    await expectFailure(() => strict.oidc.verifyToken(currentTokens(this).accessToken), 'KeycloakInvalidTokenError');
  },
);

Then('an adapter expecting the issuer of the token accepts the access token', async function (this: ScenarioContext) {
  const issuer = keycloakConfig().issuer;
  const strict = newAdapter(this, { TOKEN_VALIDATION: { EXPECTED_ISSUER: issuer } });
  assert.ok((await strict.oidc.verifyToken(currentTokens(this).accessToken)) instanceof AuthenticatedUser);
});

Then(
  'an adapter expecting EXPECTED_AUDIENCE {string} accepts the access token',
  async function (this: ScenarioContext, audience: string) {
    const strict = newAdapter(this, { TOKEN_VALIDATION: { EXPECTED_AUDIENCE: audience } });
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
  assert.equal(health.issuer, KeycloakTestContainer.issuerOf(REALM));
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
    ADMIN: { REALM_NAME: 'master', CLIENT_ID: 'admin-cli', CLIENT_SECRET_KEY: '', USERNAME: 'admin', PASSWORD: 'admin' },
  });
  assert.equal((await adapter.realms.get()).realm, 'archinest');
});

Then(
  'an adapter with a wrong admin secret fails with code {string} and status {int}',
  async function (this: ScenarioContext, code: string, status: number) {
    const error = await captureError(() => newAdapter(this, { ADMIN: { CLIENT_SECRET_KEY: 'wrong' } }).realms.get());
    assert.ok(error instanceof BaseError);
    assert.equal(error.code, code);
    assert.equal(error.httpStatus, status);
  },
);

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
  await expectFailure(() => adapterOf(this).roles.createRealm({ name: role }, false), name);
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

export function csv(value: string): string[] {
  return value === '' ? [] : value.split(',');
}

export function mockOf(world: ScenarioContext): KeycloakMock {
  return world.require<KeycloakMock>('kc.mock');
}

function bearer(accessToken: string): TokenSet {
  return { accessToken, tokenType: 'Bearer', expiresIn: 300 };
}

const MOCK_SUBJECT = '00000000-0000-4000-8000-000000000001';

const DEFECTS: Record<string, IssueTokenOptions> = {
  'text-subject': { sub: 'user-1' },
  expired: { sub: 'user-1', expiresInSeconds: -10 },
  'foreign-issuer': { sub: 'user-1', issuer: 'http://elsewhere/realms/other' },
  'wrong-type': { sub: 'user-1', type: 'Refresh' },
  'no-subject': { omitSubject: true },
};

function configureAdapter(world: ScenarioContext, adapterType: string, via = 'direct'): void {
  world.store('kc.via', via);
  if (adapterType === 'container') {
    adapterOf(world);
    return;
  }
  assert.equal(adapterType, 'mock', `unsupported adapter type ${adapterType}`);
  assert.equal(via, 'direct', 'the Keycloak mock is not reached through Envoy');
  const mock = new KeycloakMock({ realm: 'archinest', clientId: 'archinest-app' });
  world.store('kc.mock', mock);
  world.store('kc.adapter', mock);
}

Given('a configured {word} Keycloak adapter', function (this: ScenarioContext, adapterType: string) {
  configureAdapter(this, adapterType, viaOf(this));
});

Given('a configured {word} Keycloak adapter via {word}', function (this: ScenarioContext, adapterType: string, via: string) {
  configureAdapter(this, adapterType, via);
});

Then('refreshing the previous refresh token should fail with {word}', async function (this: ScenarioContext, name: string) {
  const previous = this.require<TokenSet>('kc.previous');
  await expectFailure(() => adapterOf(this).oidc.refreshToken(previous.refreshToken as string), name);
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
      sub: MOCK_SUBJECT,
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

const TOKEN_PATH = '/realms/r/protocol/openid-connect/token';

const CERTS_PATH = '/realms/r/protocol/openid-connect/certs';

const USER_PATH = '/admin/realms/r/users/u1';

const USERS_PATH = '/admin/realms/r/users';

function serverOf(world: ScenarioContext): FakeKeycloakServer {
  return world.require<FakeKeycloakServer>('fake.server');
}

function configFor(url: string): KeycloakConfigSection {
  const config = new KeycloakConfigSection();
  config.SERVER_URL = url;
  config.REALM_NAME = 'r';
  config.CLIENT_ID = 'app';
  config.CLIENT_SECRET_KEY = 'secret';
  config.ADMIN.IS_ENABLED = true;
  config.ADMIN.REALM_NAME = 'r';
  config.ADMIN.CLIENT_ID = 'admin-client';
  config.ADMIN.CLIENT_SECRET_KEY = 'admin-secret';
  config.MAX_RETRIES = 0;
  config.TIMEOUT = 2;
  return config;
}

function adapterFor(world: ScenarioContext, url = serverOf(world).url): KeycloakAdapter {
  const adapter = new KeycloakAdapter(configFor(url));
  world.onCleanup(() => adapter.onModuleDestroy());
  return adapter;
}

async function startServer(world: ScenarioContext): Promise<FakeKeycloakServer> {
  const server = new FakeKeycloakServer();
  await server.start();
  world.store('fake.server', server);
  world.onCleanup(() => server.stop());
  return server;
}

function serveAdminTokens(server: FakeKeycloakServer, lifetime: number): void {
  let issued = 0;
  server.on('POST', TOKEN_PATH, () => {
    issued += 1;
    return { body: { access_token: `admin-token-${issued}`, expires_in: lifetime, token_type: 'Bearer' } };
  });
}

Given('a fake Keycloak server', async function (this: ScenarioContext) {
  serveAdminTokens(await startServer(this), 300);
});

When(
  'a Keycloak error with status {int} and message {string} is mapped for operation {string}',
  async function (this: ScenarioContext, status: number, message: string, operation: string) {
    const server = serverOf(this);
    const reply = { status, body: { errorMessage: message } };
    const adapter = adapterFor(this);
    const actions: Record<string, [string, string, () => Promise<unknown>]> = {
      create_user: ['POST', USERS_PATH, () => adapter.users.create({ username: 'x' })],
      update_user: ['PUT', USER_PATH, () => adapter.users.update('u1', { firstName: 'x' })],
      get_user: ['GET', USER_PATH, () => adapter.users.get('u1')],
    };
    const action = actions[operation];
    assert.ok(action !== undefined, `unknown operation ${operation}`);
    server.on('GET', USER_PATH, { body: { id: 'u1', username: 'u' } });
    server.on(action[0], action[1], reply);
    this.store('error', await captureError(action[2]));
    this.store('http.message', message);
  },
);

Then('the mapped error is a {word}', function (this: ScenarioContext, name: string) {
  const error = this.get('error');
  assert.ok(error instanceof BaseError);
  assert.equal(error.constructor.name, name);
});

Then(
  'the mapped error has code {string} and {word} the upstream message',
  function (this: ScenarioContext, code: string, exposure: string) {
    const error = this.get('error');
    assert.ok(error instanceof BaseError);
    assert.equal(error.code, code);
    const message = this.require<string>('http.message');
    const visible = error.message.includes(message) || JSON.stringify(error.details ?? {}).includes(message);
    assert.equal(visible, exposure === 'exposes');
  },
);

Given('a fake Keycloak server that publishes a signing key', async function (this: ScenarioContext) {
  const server = await startServer(this);
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'fake-key', alg: 'ES256', use: 'sig' };
  server.on('GET', CERTS_PATH, { body: { keys: [jwk] } });
  this.store('http.key', privateKey);
});

async function signedToken(world: ScenarioContext, index: number): Promise<string> {
  return new SignJWT({ typ: 'Bearer', azp: 'app' })
    .setProtectedHeader({ alg: 'ES256', kid: 'fake-key' })
    .setIssuer(`${serverOf(world).url}/realms/r`)
    .setSubject(`user-${index}`)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(world.require<Awaited<ReturnType<typeof generateKeyPair>>['privateKey']>('http.key'));
}

When('{int} tokens signed by that key are validated by one adapter', async function (this: ScenarioContext, count: number) {
  const adapter = adapterFor(this);
  for (let index = 0; index < count; index += 1) {
    const user = await adapter.oidc.verifyToken(await signedToken(this, index));
    assert.equal(user.sub, `user-${index}`);
  }
});

Then('the JWKS endpoint should have been fetched {int} times', function (this: ScenarioContext, times: number) {
  assert.equal(serverOf(this).count('GET', CERTS_PATH), times);
});

When('the fake Keycloak server is stopped', async function (this: ScenarioContext) {
  this.store('http.token', await signedToken(this, 99));
  this.store('http.url', serverOf(this).url);
  await serverOf(this).stop();
});

Then('a new adapter validating a token signed by that key reports {string}', async function (this: ScenarioContext, code: string) {
  const adapter = adapterFor(this, this.require<string>('http.url'));
  const error = await captureError(() => adapter.oidc.verifyToken(this.require<string>('http.token')));
  assert.ok(error instanceof BaseError);
  assert.equal(error.code, code);
});

Given('a fake Keycloak server that issues admin tokens valid for {int} seconds', async function (this: ScenarioContext, lifetime: number) {
  const server = await startServer(this);
  serveAdminTokens(server, lifetime);
  server.on('GET', USER_PATH, { body: { id: 'u1', username: 'u' } });
});

Given('a fake Keycloak server that rejects the first admin token', async function (this: ScenarioContext) {
  const server = await startServer(this);
  serveAdminTokens(server, 300);
  server.on('GET', USER_PATH, (request) =>
    request.authorization === 'Bearer admin-token-1' ? { status: 401, body: { error: 'expired' } } : { body: { id: 'u1', username: 'u' } },
  );
});

When('{int} concurrent admin calls run', async function (this: ScenarioContext, calls: number) {
  const adapter = adapterFor(this);
  const results = await Promise.allSettled(Array.from({ length: calls }, () => adapter.users.get('u1')));
  const failure = results.find((result) => result.status === 'rejected');
  this.store('error', failure === undefined ? undefined : (failure as PromiseRejectedResult).reason);
});

Then('the admin token endpoint should have been called {int} times', function (this: ScenarioContext, times: number) {
  assert.equal(serverOf(this).count('POST', TOKEN_PATH), times);
});

Then('exchanging the token for the audience {string} should fail with {word}', async function (this: ScenarioContext, audience: string, name: string) {
  await expectFailure(() => adapterOf(this).oidc.exchangeToken(currentTokens(this).accessToken, { audience }), name);
});

function groupId(world: ScenarioContext): string {
  return world.require<string>('kc.groupId');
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

When('I update the realm with the unknown field {string}', async function (this: ScenarioContext, field: string) {
  this.store('error', await captureError(() => adapterOf(this).realms.update({ [field]: true })));
});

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
