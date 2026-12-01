import assert from 'node:assert/strict';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { JWK } from 'jose';
import { Given, Then, When } from '@cucumber/cucumber';
import { BaseError, KeycloakConfigSection } from '@archinest/core';
import { KeycloakAdapter } from '@archinest/keycloak';
import { FakeKeycloakServer } from '../support/keycloak-fake-server.js';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

const TOKEN_PATH = '/realms/r/protocol/openid-connect/token';
const CERTS_PATH = '/realms/r/protocol/openid-connect/certs';
const USER_PATH = '/admin/realms/r/users/u1';
const USERS_PATH = '/admin/realms/r/users';

function serverOf(world: ScenarioContext): FakeKeycloakServer {
  return world.require<FakeKeycloakServer>('fake.server');
}

function configFor(url: string): KeycloakConfigSection {
  return Object.assign(new KeycloakConfigSection(), {
    SERVER_URL: url,
    REALM: 'r',
    CLIENT_ID: 'app',
    CLIENT_SECRET: 'secret',
    ADMIN_REALM: 'r',
    ADMIN_CLIENT_ID: 'admin-client',
    ADMIN_CLIENT_SECRET: 'admin-secret',
    MAX_RETRIES: 0,
    TIMEOUT_SECONDS: 2,
  });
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
  'a Keycloak error with status {int} and message {string} is mapped for the operation {string}',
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

Then(
  'the mapped error is a {word} with code {string} and {word} the upstream message',
  function (this: ScenarioContext, name: string, code: string, exposure: string) {
    const error = this.get('error');
    assert.ok(error instanceof BaseError);
    assert.equal(error.constructor.name, name);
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
