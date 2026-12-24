import 'reflect-metadata';
import {
  KeycloakBadRequestError,
  KeycloakConfigSection,
  KeycloakInsufficientPermissionsError,
  KeycloakInternalError,
  KeycloakInvalidCredentialsError,
  KeycloakInvalidTokenError,
  KeycloakTokenExpiredError,
  KeycloakUnavailableError,
} from '@archinest/core';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AuthenticatedUser,
  KeycloakAdapter,
  KeycloakMock,
} from '../src/index.js';
import { FakeKeycloakServer } from './fake-keycloak-server.js';

const server = new FakeKeycloakServer();
const OPENID = '/realms/r/protocol/openid-connect';

let mock: KeycloakMock;
let adapter: KeycloakAdapter;

function makeConfig(
  overrides: Partial<KeycloakConfigSection> = {},
  validation: Partial<KeycloakConfigSection['TOKEN_VALIDATION']> = {},
): KeycloakConfigSection {
  const config = Object.assign(new KeycloakConfigSection(), {
    SERVER_URL: server.url,
    REALM_NAME: 'r',
    CLIENT_ID: 'app',
    CLIENT_SECRET_KEY: 'secret',
    MAX_RETRIES: 1,
    TIMEOUT: 2,
    ...overrides,
  });
  Object.assign(config.TOKEN_VALIDATION, validation);
  return config;
}

function serveJwks(): void {
  server.on('GET', `${OPENID}/certs`, async () => ({ body: await mock.oidc.getJwks() }));
}

const tokenBody = {
  access_token: 'at',
  refresh_token: 'rt',
  id_token: 'it',
  token_type: 'Bearer',
  expires_in: 300,
  refresh_expires_in: 1800,
  scope: 'openid profile',
  session_state: 'ss',
};

beforeAll(async () => {
  await server.start();
});

afterAll(async () => {
  await server.stop();
});

beforeEach(() => {
  mock = new KeycloakMock({ realm: 'r', issuer: `${server.url}/realms/r`, clientId: 'app' });
  server.reset();
  adapter = new KeycloakAdapter(makeConfig());
});

afterEach(() => {
  adapter.onModuleDestroy();
});

describe('token grants', () => {
  it('posts the password grant as a form with client credentials', async () => {
    server.on('POST', `${OPENID}/token`, { body: tokenBody });

    const tokens = await adapter.oidc.getToken('alice', 'pw', { scope: 'openid', totp: '123456' });

    expect(tokens).toEqual({
      accessToken: 'at',
      refreshToken: 'rt',
      idToken: 'it',
      tokenType: 'Bearer',
      expiresIn: 300,
      refreshExpiresIn: 1800,
      scope: 'openid profile',
      sessionState: 'ss',
    });
    const form = server.requests[0]?.form;
    expect(server.requests[0]?.headers['content-type']).toBe('application/x-www-form-urlencoded');
    expect(Object.fromEntries(form ?? [])).toEqual({
      client_id: 'app',
      client_secret: 'secret',
      grant_type: 'password',
      username: 'alice',
      password: 'pw',
      scope: 'openid',
      totp: '123456',
    });
  });

  it('omits the client secret for public clients and empty optional fields', async () => {
    adapter.onModuleDestroy();
    adapter = new KeycloakAdapter(makeConfig({ CLIENT_SECRET_KEY: '' }));
    server.on('POST', `${OPENID}/token`, { body: tokenBody });

    await adapter.oidc.getToken('alice', 'pw');

    expect(Object.fromEntries(server.requests[0]?.form ?? [])).toEqual({
      client_id: 'app',
      grant_type: 'password',
      scope: 'openid',
      username: 'alice',
      password: 'pw',
    });
  });

  it('supports client credentials, authorization code and refresh grants', async () => {
    server.on('POST', `${OPENID}/token`, { body: { access_token: 'x', expires_in: 60 } });

    const credentials = await adapter.oidc.getClientCredentialsToken({ scope: 'a b' });
    await adapter.oidc.getTokenFromCode('the-code', 'http://cb', 'verifier');
    await adapter.oidc.refreshToken('old-refresh');

    expect(credentials).toEqual({ accessToken: 'x', tokenType: 'Bearer', expiresIn: 60 });
    const forms = server.requests.map((request) => Object.fromEntries(request.form));
    expect(forms[0]).toMatchObject({ grant_type: 'client_credentials', scope: 'a b' });
    expect(forms[1]).toMatchObject({
      grant_type: 'authorization_code',
      code: 'the-code',
      redirect_uri: 'http://cb',
      code_verifier: 'verifier',
    });
    expect(forms[2]).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'old-refresh' });
  });

  it('performs token exchange with the standard parameters', async () => {
    server.on('POST', `${OPENID}/token`, { body: { access_token: 'x', expires_in: 60, issued_token_type: 'urn:t' } });

    const exchanged = await adapter.oidc.exchangeToken('subject', {
      audience: 'other',
      scope: 'openid',
      requestedSubject: 'bob',
      requestedTokenType: 'urn:ietf:params:oauth:token-type:refresh_token',
    });
    await adapter.oidc.exchangeToken('subject2', { subjectTokenType: 'urn:custom', subjectIssuer: 'idp' });

    expect(exchanged.issuedTokenType).toBe('urn:t');
    expect(Object.fromEntries(server.requests[0]?.form ?? [])).toMatchObject({
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      subject_token: 'subject',
      subject_token_type: 'urn:ietf:params:oauth:token-type:access_token',
      requested_token_type: 'urn:ietf:params:oauth:token-type:refresh_token',
      audience: 'other',
      scope: 'openid',
      requested_subject: 'bob',
    });
    expect(Object.fromEntries(server.requests[1]?.form ?? [])).toMatchObject({
      subject_token_type: 'urn:custom',
      subject_issuer: 'idp',
    });
  });

  it('rejects a token response without an access token', async () => {
    server.on('POST', `${OPENID}/token`, { body: { nope: true } });

    await expect(adapter.oidc.getToken('a', 'b')).rejects.toBeInstanceOf(KeycloakInternalError);
  });

  it('maps invalid credentials, client errors and unavailable servers', async () => {
    server.on('POST', `${OPENID}/token`, { status: 401, body: { error: 'invalid_grant', error_description: 'Invalid user credentials' } });
    await expect(adapter.oidc.getToken('a', 'b')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);

    server.on('POST', `${OPENID}/token`, { status: 400, body: { error: 'unsupported_grant_type', error_description: 'nope' } });
    await expect(adapter.oidc.getToken('a', 'b')).rejects.toBeInstanceOf(KeycloakBadRequestError);

    server.on('POST', `${OPENID}/token`, { status: 503 });
    await expect(adapter.oidc.getToken('a', 'b')).rejects.toBeInstanceOf(KeycloakUnavailableError);
    expect(server.calls('POST', `${OPENID}/token`)).toHaveLength(3);
  });

  it('keeps the transport failure as the cause', async () => {
    server.on('POST', `${OPENID}/token`, { status: 401, body: { error: 'invalid_grant' } });

    const error = await adapter.oidc.getToken('a', 'b').catch((thrown: unknown) => thrown);

    expect((error as Error).cause).toMatchObject({ name: 'KeycloakHttpFailure' });
  });
});

describe('logout, revocation, introspection and userinfo', () => {
  it('logs out with the refresh token and revokes tokens with a hint', async () => {
    server.on('POST', `${OPENID}/logout`, { status: 204 });
    server.on('POST', `${OPENID}/revoke`, { status: 200 });

    await adapter.oidc.logout('rt');
    await adapter.oidc.revokeToken('at');
    await adapter.oidc.revokeToken('rt', 'refresh_token');

    expect(Object.fromEntries(server.requests[0]?.form ?? [])).toEqual({
      client_id: 'app',
      client_secret: 'secret',
      refresh_token: 'rt',
    });
    expect(Object.fromEntries(server.requests[1]?.form ?? [])).toMatchObject({ token: 'at', token_type_hint: 'access_token' });
    expect(Object.fromEntries(server.requests[2]?.form ?? [])).toMatchObject({ token: 'rt', token_type_hint: 'refresh_token' });
  });

  it('maps a failed logout', async () => {
    server.on('POST', `${OPENID}/logout`, { status: 400, body: { error: 'invalid_grant' } });

    await expect(adapter.oidc.logout('stale')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
  });

  it('introspects tokens', async () => {
    server.on('POST', `${OPENID}/token/introspect`, {
      body: { active: true, sub: 's', username: 'alice', client_id: 'app', scope: 'openid', exp: 10, iat: 5, extra: 1 },
    });

    const result = await adapter.oidc.introspectToken('at');

    expect(result).toMatchObject({ active: true, sub: 's', username: 'alice', clientId: 'app', scope: 'openid', exp: 10, iat: 5 });
    expect(result.claims['extra']).toBe(1);
    expect(Object.fromEntries(server.requests[0]?.form ?? [])).toMatchObject({ token: 'at', client_id: 'app' });

    server.on('POST', `${OPENID}/token/introspect`, { body: { active: false } });
    expect((await adapter.oidc.introspectToken('at')).active).toBe(false);
  });

  it('fetches userinfo with the bearer token', async () => {
    server.on('GET', `${OPENID}/userinfo`, { body: { sub: 's', email: 'a@b.c' } });

    const info = await adapter.oidc.getUserInfo('at');

    expect(info).toEqual({ sub: 's', email: 'a@b.c' });
    expect(server.requests[0]?.headers['authorization']).toBe('Bearer at');
  });

  it('maps a rejected userinfo call and a malformed response to invalid token', async () => {
    server.on('GET', `${OPENID}/userinfo`, { status: 401 });
    await expect(adapter.oidc.getUserInfo('bad')).rejects.toBeInstanceOf(KeycloakInvalidTokenError);

    server.on('GET', `${OPENID}/userinfo`, { body: { email: 'no-sub' } });
    await expect(adapter.oidc.getUserInfo('bad')).rejects.toBeInstanceOf(KeycloakInvalidTokenError);

    server.on('GET', `${OPENID}/userinfo`, { status: 403 });
    await expect(adapter.oidc.getUserInfo('bad')).rejects.toBeInstanceOf(KeycloakInsufficientPermissionsError);
  });
});

describe('discovery and health', () => {
  it('reads the discovery document and reports health', async () => {
    server.on('GET', '/realms/r/.well-known/openid-configuration', { body: { issuer: `${server.url}/realms/r` } });

    expect(await adapter.oidc.getWellKnownConfiguration()).toEqual({ issuer: `${server.url}/realms/r` });
    const health = await adapter.check();
    expect(health.status).toBe('up');
    expect(health.issuer).toBe(`${server.url}/realms/r`);
    expect(health.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('reports down without throwing when Keycloak fails or is unreachable', async () => {
    server.on('GET', '/realms/r/.well-known/openid-configuration', { status: 500, body: { error: 'boom' } });
    const failing = await adapter.check();
    expect(failing.status).toBe('down');
    expect(failing.error).toContain('KEYCLOAK_ERROR');

    server.on('GET', '/realms/r/.well-known/openid-configuration', { destroy: true });
    expect((await adapter.check()).status).toBe('down');
  });

  it('times out slow responses', async () => {
    adapter.onModuleDestroy();
    adapter = new KeycloakAdapter(makeConfig({ TIMEOUT: 0.1, MAX_RETRIES: 0 }));
    server.on('GET', '/realms/r/.well-known/openid-configuration', { delayMs: 500, body: {} });

    const error = await adapter.oidc.getWellKnownConfiguration().catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(KeycloakUnavailableError);
    expect((error as KeycloakUnavailableError).details).toEqual({ reason: 'timeout' });
  });

  it('retries idempotent requests on connection loss and on 503 but not posts', async () => {
    let attempts = 0;
    server.on('GET', '/realms/r/.well-known/openid-configuration', () => {
      attempts += 1;
      return attempts === 1 ? { destroy: true } : { body: { issuer: 'ok' } };
    });
    expect((await adapter.oidc.getWellKnownConfiguration())['issuer']).toBe('ok');
    expect(attempts).toBe(2);

    let posts = 0;
    server.on('POST', `${OPENID}/token`, () => {
      posts += 1;
      return { destroy: true };
    });
    await expect(adapter.oidc.getToken('a', 'b')).rejects.toBeInstanceOf(KeycloakUnavailableError);
    expect(posts).toBe(1);
  });

  it('gives up after the configured number of retries', async () => {
    adapter.onModuleDestroy();
    adapter = new KeycloakAdapter(makeConfig({ MAX_RETRIES: 2 }));
    server.on('GET', '/realms/r/.well-known/openid-configuration', { status: 503 });

    await expect(adapter.oidc.getWellKnownConfiguration()).rejects.toBeInstanceOf(KeycloakUnavailableError);
    expect(server.calls('GET', '/realms/r/.well-known/openid-configuration')).toHaveLength(3);
  });
});

describe('local token verification', () => {
  it('verifies a signed token against the fetched JWKS and caches the key set', async () => {
    serveJwks();
    const token = await mock.issueToken({ sub: 'u1', username: 'alice', realmRoles: ['user'], scopes: ['openid', 'email'] });

    const user = await adapter.oidc.verifyToken(token);
    await adapter.oidc.verifyToken(token);

    expect(user).toBeInstanceOf(AuthenticatedUser);
    expect(user.username).toBe('alice');
    expect(user.realmRoles).toEqual(['user']);
    expect(server.calls('GET', `${OPENID}/certs`)).toHaveLength(1);
  });

  it('refetches the key set after the cache ttl', async () => {
    adapter.onModuleDestroy();
    adapter = new KeycloakAdapter(makeConfig({ JWKS_CACHE_TTL_SECONDS: 0 }));
    serveJwks();
    const token = await mock.issueToken({ sub: 'u1' });

    await adapter.oidc.verifyToken(token);
    await adapter.oidc.verifyToken(token);

    expect(server.calls('GET', `${OPENID}/certs`)).toHaveLength(2);
  });

  it('shares one in-flight JWKS fetch between concurrent verifications', async () => {
    server.on('GET', `${OPENID}/certs`, async () => ({ body: await mock.oidc.getJwks(), delayMs: 50 }));
    const token = await mock.issueToken({ sub: 'u1' });

    await Promise.all([adapter.oidc.verifyToken(token), adapter.oidc.verifyToken(token), adapter.oidc.verifyToken(token)]);

    expect(server.calls('GET', `${OPENID}/certs`)).toHaveLength(1);
  });

  it('refetches once for an unknown key id, then respects the minimum refetch interval', async () => {
    serveJwks();
    const rotated = await generateKeyPair('ES256');
    const jwk = { ...(await exportJWK(rotated.publicKey)), kid: 'rotated', alg: 'ES256' };
    const rotatedToken = await new SignJWT({ typ: 'Bearer' })
      .setProtectedHeader({ alg: 'ES256', kid: 'rotated' })
      .setIssuer(`${server.url}/realms/r`)
      .setSubject('u')
      .setExpirationTime('5m')
      .sign(rotated.privateKey);

    await adapter.oidc.verifyToken(await mock.issueToken({ sub: 'u1' }));
    await expect(adapter.oidc.verifyToken(rotatedToken)).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    expect(server.calls('GET', `${OPENID}/certs`)).toHaveLength(1);

    adapter.onModuleDestroy();
    adapter = new KeycloakAdapter(makeConfig({ JWKS_MIN_REFETCH_SECONDS: 0 }));
    let served = 0;
    server.on('GET', `${OPENID}/certs`, async () => {
      served += 1;
      const base = await mock.oidc.getJwks();
      return { body: served === 1 ? base : { keys: [...base.keys, jwk] } };
    });
    await adapter.oidc.verifyToken(await mock.issueToken({ sub: 'u1' }));
    const user = await adapter.oidc.verifyToken(rotatedToken);

    expect(user.sub).toBe('u');
    expect(served).toBe(2);
  });

  it('rejects expired tokens, wrong issuers, wrong audiences and non-bearer tokens', async () => {
    serveJwks();

    await expect(adapter.oidc.verifyToken(await mock.issueToken({ expiresInSeconds: -30 }))).rejects.toBeInstanceOf(
      KeycloakTokenExpiredError,
    );
    await expect(adapter.oidc.verifyToken(await mock.issueToken({ issuer: 'http://evil/realms/r' }))).rejects.toBeInstanceOf(
      KeycloakInvalidTokenError,
    );
    await expect(adapter.oidc.verifyToken(await mock.issueToken({ type: 'ID' }))).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    await expect(
      adapter.oidc.verifyToken(await mock.issueToken({ audience: 'someone-else' }), { audience: 'orders-api' }),
    ).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    await expect(adapter.oidc.verifyToken(await mock.issueToken({ audience: 'orders-api' }), { audience: 'orders-api' })).resolves.toBeInstanceOf(
      AuthenticatedUser,
    );
  });

  it('honours the configured audience, leeway and issuer switches', async () => {
    serveJwks();
    adapter.onModuleDestroy();
    adapter = new KeycloakAdapter(makeConfig({}, { EXPECTED_AUDIENCE: 'orders-api', LEEWAY_SECONDS: 60 }));

    await expect(adapter.oidc.verifyToken(await mock.issueToken({}))).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    await expect(adapter.oidc.verifyToken(await mock.issueToken({ audience: 'orders-api', expiresInSeconds: -30 }))).resolves.toBeInstanceOf(
      AuthenticatedUser,
    );

    adapter.onModuleDestroy();
    adapter = new KeycloakAdapter(makeConfig({}, { VERIFY_ISSUER: false }));
    await expect(adapter.oidc.verifyToken(await mock.issueToken({ issuer: 'http://anywhere/realms/x' }))).resolves.toBeInstanceOf(
      AuthenticatedUser,
    );
  });

  it('rejects a token signed by another key, a forged alg none token and garbage', async () => {
    serveJwks();
    const other = new KeycloakMock({ realm: 'r', issuer: `${server.url}/realms/r` });
    const none = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(
      JSON.stringify({ sub: 'u', typ: 'Bearer', iss: `${server.url}/realms/r`, exp: 4_000_000_000 }),
    ).toString('base64url')}.`;

    await expect(adapter.oidc.verifyToken(await other.issueToken({}))).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    await expect(adapter.oidc.verifyToken(none)).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    await expect(adapter.oidc.verifyToken('garbage')).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
  });

  it('rejects a token without a subject', async () => {
    serveJwks();
    const token = await mock.issueToken({ omitSubject: true });

    await expect(adapter.oidc.verifyToken(token)).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
  });

  it('reports an unreachable JWKS endpoint as unavailable', async () => {
    server.on('GET', `${OPENID}/certs`, { status: 500 });
    await expect(adapter.oidc.verifyToken(await mock.issueToken({}))).rejects.toBeInstanceOf(KeycloakUnavailableError);

    server.on('GET', `${OPENID}/certs`, { body: { nokeys: true } });
    await expect(adapter.oidc.verifyToken(await mock.issueToken({}))).rejects.toBeInstanceOf(KeycloakUnavailableError);

    server.on('GET', `${OPENID}/certs`, { status: 404 });
    await expect(adapter.oidc.verifyToken(await mock.issueToken({}))).rejects.toBeInstanceOf(KeycloakUnavailableError);
  });
});

describe('remote introspection', () => {
  it('rejects a locally valid token that Keycloak reports inactive', async () => {
    serveJwks();
    server.on('POST', `${OPENID}/token/introspect`, { body: { active: false } });
    const token = await mock.issueToken({ sub: 'u1' });

    await expect(adapter.oidc.verifyToken(token, { remote: true })).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    await expect(adapter.oidc.verifyToken(token)).resolves.toBeInstanceOf(AuthenticatedUser);
  });

  it('introspects on request and caches active results for the configured ttl', async () => {
    adapter.onModuleDestroy();
    adapter = new KeycloakAdapter(makeConfig({ REMOTE_CACHE_TTL_SECONDS: 60 }));
    serveJwks();
    server.on('POST', `${OPENID}/token/introspect`, { body: { active: true } });
    const token = await mock.issueToken({ sub: 'u1' });

    await adapter.oidc.verifyToken(token, { remote: true });
    await adapter.oidc.verifyToken(token, { remote: true });
    await adapter.oidc.verifyToken(await mock.issueToken({ sub: 'u2' }), { remote: true });

    expect(server.calls('POST', `${OPENID}/token/introspect`)).toHaveLength(2);
  });

  it('does not cache without a ttl and never caches inactive results', async () => {
    adapter.onModuleDestroy();
    adapter = new KeycloakAdapter(makeConfig());
    serveJwks();
    server.on('POST', `${OPENID}/token/introspect`, { body: { active: true } });
    const token = await mock.issueToken({ sub: 'u1' });

    await adapter.oidc.verifyToken(token, { remote: true });
    await adapter.oidc.verifyToken(token, { remote: true });
    expect(server.calls('POST', `${OPENID}/token/introspect`)).toHaveLength(2);

    adapter.onModuleDestroy();
    adapter = new KeycloakAdapter(makeConfig({ REMOTE_CACHE_TTL_SECONDS: 60 }));
    server.on('POST', `${OPENID}/token/introspect`, { body: { active: false } });
    await expect(adapter.oidc.verifyToken(token, { remote: true })).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    await expect(adapter.oidc.verifyToken(token, { remote: true })).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    expect(server.calls('POST', `${OPENID}/token/introspect`)).toHaveLength(4);
  });
});
