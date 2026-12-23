import {
  KeycloakBadRequestError,
  KeycloakConflictError,
  KeycloakInsufficientPermissionsError,
  KeycloakInternalError,
  KeycloakRateLimitedError,
  KeycloakResourceExistsError,
  KeycloakResourceNotFoundError,
  KeycloakUnavailableError,
} from '@archinest/core';
import { describe, expect, it } from 'vitest';
import {
  installAdminHarness,
  server,
  ADMIN,
  TOKEN_PATH,
  MASTER_TOKEN_PATH,
  adapter,
  makeConfig,
  serveAdminTokens,
  admin,
  lastAdminRequest,
  replaceAdapter,
} from './harness.js';

installAdminHarness();

describe('admin authentication', () => {
  it('uses the admin client credentials in the admin realm and sends a bearer token', async () => {
    admin('GET', '/users/u1', { body: { id: 'u1', username: 'alice' } });

    await adapter.users.get('u1');

    expect(Object.fromEntries(server.requests[0]?.form ?? [])).toEqual({
      grant_type: 'client_credentials',
      client_id: 'admin-client',
      client_secret: 'admin-secret',
    });
    expect(lastAdminRequest().headers['authorization']).toBe('Bearer admin-token-1');
  });

  it('uses the password grant on the master realm when an admin user is configured', async () => {
    replaceAdapter(
      makeConfig({
        ADMIN_REALM: 'master',
        ADMIN_CLIENT_ID: 'admin-cli',
        ADMIN_CLIENT_SECRET: '',
        ADMIN_USERNAME: 'root',
        ADMIN_PASSWORD: 'toor',
      }),
    );
    serveAdminTokens(MASTER_TOKEN_PATH);
    admin('GET', '/users/u1', { body: { id: 'u1' } });

    await adapter.users.get('u1');

    expect(Object.fromEntries(server.requests[0]?.form ?? [])).toEqual({
      grant_type: 'password',
      client_id: 'admin-cli',
      username: 'root',
      password: 'toor',
    });
  });

  it('falls back to the application client service account', async () => {
    replaceAdapter(makeConfig({ ADMIN_CLIENT_SECRET: '' }));
    admin('GET', '/users/u1', { body: { id: 'u1' } });

    await adapter.users.get('u1');

    expect(Object.fromEntries(server.requests[0]?.form ?? [])).toEqual({
      grant_type: 'client_credentials',
      client_id: 'app',
      client_secret: 'secret',
    });
  });

  it('fails clearly when no admin credentials exist', async () => {
    replaceAdapter(makeConfig({ ADMIN_CLIENT_SECRET: '', CLIENT_SECRET: '' }));

    const error = await adapter.users.get('u1').catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(KeycloakInternalError);
    expect((error as KeycloakInternalError).details).toEqual({ reason: 'admin credentials are not configured' });
    expect(server.requests).toHaveLength(0);
  });

  it('caches the admin token until it nears expiry and shares one concurrent fetch', async () => {
    admin('GET', '/users/u1', { body: { id: 'u1' } });

    await Promise.all([adapter.users.get('u1'), adapter.users.get('u1'), adapter.users.get('u1')]);
    await adapter.users.get('u1');

    expect(server.calls('POST', TOKEN_PATH)).toHaveLength(1);
  });

  it('fetches a new admin token once the cached one is about to expire', async () => {
    serveAdminTokens(TOKEN_PATH, 5);
    admin('GET', '/users/u1', { body: { id: 'u1' } });

    await adapter.users.get('u1');
    await adapter.users.get('u1');

    expect(server.calls('POST', TOKEN_PATH)).toHaveLength(2);
  });

  it('refreshes the admin token once when the admin API rejects it', async () => {
    let calls = 0;
    admin('GET', '/users/u1', () => {
      calls += 1;
      return calls === 1 ? { status: 401, body: { error: 'HTTP 401 Unauthorized' } } : { body: { id: 'u1' } };
    });

    await expect(adapter.users.get('u1')).resolves.toMatchObject({ id: 'u1' });

    expect(server.calls('POST', TOKEN_PATH)).toHaveLength(2);
    expect(lastAdminRequest().headers['authorization']).toBe('Bearer admin-token-2');
  });

  it('reports persistently rejected admin credentials as an internal error', async () => {
    admin('GET', '/users/u1', { status: 401 });

    const error = await adapter.users.get('u1').catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(KeycloakInternalError);
    expect((error as KeycloakInternalError).code).toBe('KEYCLOAK_ERROR');
    expect(server.calls('GET', `${ADMIN}/users/u1`)).toHaveLength(2);
  });

  it('maps rejected admin client credentials at the token endpoint to an internal error', async () => {
    server.on('POST', TOKEN_PATH, { status: 401, body: { error: 'invalid_client' } });
    const first = await adapter.users.get('u1').catch((thrown: unknown) => thrown);
    expect(first).toBeInstanceOf(KeycloakInternalError);

    server.on('POST', TOKEN_PATH, { status: 400, body: { error: 'invalid_grant', error_description: 'bad' } });
    const second = await adapter.users.get('u1').catch((thrown: unknown) => thrown);
    expect(second).toBeInstanceOf(KeycloakInternalError);
    expect((second as KeycloakInternalError).message).toBe('Keycloak admin credentials rejected');
    expect((second as KeycloakInternalError).cause).toBeDefined();
  });
});

describe('error mapping on the admin API', () => {
  it.each([
    [400, { errorMessage: 'Password policy not met' }, KeycloakBadRequestError],
    [403, undefined, KeycloakInsufficientPermissionsError],
    [404, { error: 'User not found' }, KeycloakResourceNotFoundError],
    [409, { errorMessage: 'conflict' }, KeycloakConflictError],
    [429, undefined, KeycloakRateLimitedError],
    [503, undefined, KeycloakUnavailableError],
    [500, undefined, KeycloakInternalError],
  ])('maps status %i', async (status, body, Expected) => {
    admin('GET', '/users/u1', { status, body });

    const error = await adapter.users.get('u1').catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(Expected);
    expect((error as Error).cause).toMatchObject({ name: 'KeycloakHttpFailure' });
  });

  it('maps conflicts on creation to already exists', async () => {
    admin('POST', '/users', { status: 409, body: { errorMessage: 'User exists with same username' } });
    admin('POST', '/roles', { status: 409 });
    admin('POST', '/groups', { status: 409 });
    admin('POST', '/clients', { status: 409 });

    await expect(adapter.users.create({ username: 'a' })).rejects.toBeInstanceOf(KeycloakResourceExistsError);
    await expect(adapter.roles.createRealm({ name: 'a' }, false)).rejects.toBeInstanceOf(KeycloakResourceExistsError);
    await expect(adapter.groups.create('a')).rejects.toBeInstanceOf(KeycloakResourceExistsError);
    await expect(adapter.clients.create({ clientId: 'a' }, false)).rejects.toBeInstanceOf(KeycloakResourceExistsError);
  });

  it('exposes the Keycloak message for client errors only', async () => {
    admin('POST', '/users', { status: 400, body: { errorMessage: 'Password policy not met' } });

    const error = await adapter.users.create({ username: 'a' }).catch((thrown: unknown) => thrown);

    expect((error as KeycloakBadRequestError).message).toBe('Password policy not met');
  });

  it('url-encodes path segments', async () => {
    admin('GET', '/users/a%2Fb%20c', { body: { id: 'x' } });

    await expect(adapter.users.get('a/b c')).resolves.toMatchObject({ id: 'x' });
  });
});
