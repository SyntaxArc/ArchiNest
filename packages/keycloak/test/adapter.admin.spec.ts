import 'reflect-metadata';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  KeycloakAdapter,
  KeycloakBadRequestError,
  KeycloakConfigSection,
  KeycloakConflictError,
  KeycloakInsufficientPermissionsError,
  KeycloakInternalError,
  KeycloakRateLimitedError,
  KeycloakResourceExistsError,
  KeycloakResourceNotFoundError,
  KeycloakUnavailableError,
} from '../src/index.js';
import { FakeKeycloakServer } from './fake-keycloak-server.js';
import type { FakeHandler, FakeReply } from './fake-keycloak-server.js';

const server = new FakeKeycloakServer();
const ADMIN = '/admin/realms/r';
const TOKEN_PATH = '/realms/r/protocol/openid-connect/token';
const MASTER_TOKEN_PATH = '/realms/master/protocol/openid-connect/token';

let adapter: KeycloakAdapter;
let issued = 0;

function makeConfig(overrides: Partial<KeycloakConfigSection> = {}): KeycloakConfigSection {
  return Object.assign(new KeycloakConfigSection(), {
    SERVER_URL: server.url,
    REALM: 'r',
    CLIENT_ID: 'app',
    CLIENT_SECRET: 'secret',
    ADMIN_REALM: 'r',
    ADMIN_CLIENT_ID: 'admin-client',
    ADMIN_CLIENT_SECRET: 'admin-secret',
    MAX_RETRIES: 0,
    TIMEOUT_SECONDS: 2,
    ...overrides,
  });
}

function serveAdminTokens(path = TOKEN_PATH, expiresIn = 300): void {
  server.on('POST', path, () => {
    issued += 1;
    return { body: { access_token: `admin-token-${issued}`, expires_in: expiresIn, token_type: 'Bearer' } };
  });
}

function admin(method: string, path: string, reply: FakeReply | FakeHandler = { status: 204 }): void {
  server.on(method, `${ADMIN}${path}`, reply);
}

function lastAdminRequest() {
  const request = server.requests.filter((candidate) => candidate.path.startsWith('/admin')).at(-1);
  if (request === undefined) throw new Error('no admin request recorded');
  return request;
}

beforeAll(async () => {
  await server.start();
});

afterAll(async () => {
  await server.stop();
});

beforeEach(() => {
  server.reset();
  issued = 0;
  serveAdminTokens();
  adapter = new KeycloakAdapter(makeConfig());
});

afterEach(() => {
  adapter.onModuleDestroy();
});

describe('admin authentication', () => {
  it('uses the admin client credentials in the admin realm and sends a bearer token', async () => {
    admin('GET', '/users/u1', { body: { id: 'u1', username: 'alice' } });

    await adapter.getUser('u1');

    expect(Object.fromEntries(server.requests[0]?.form ?? [])).toEqual({
      grant_type: 'client_credentials',
      client_id: 'admin-client',
      client_secret: 'admin-secret',
    });
    expect(lastAdminRequest().headers['authorization']).toBe('Bearer admin-token-1');
  });

  it('uses the password grant on the master realm when an admin user is configured', async () => {
    adapter.onModuleDestroy();
    adapter = new KeycloakAdapter(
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

    await adapter.getUser('u1');

    expect(Object.fromEntries(server.requests[0]?.form ?? [])).toEqual({
      grant_type: 'password',
      client_id: 'admin-cli',
      username: 'root',
      password: 'toor',
    });
  });

  it('falls back to the application client service account', async () => {
    adapter.onModuleDestroy();
    adapter = new KeycloakAdapter(makeConfig({ ADMIN_CLIENT_SECRET: '' }));
    admin('GET', '/users/u1', { body: { id: 'u1' } });

    await adapter.getUser('u1');

    expect(Object.fromEntries(server.requests[0]?.form ?? [])).toEqual({
      grant_type: 'client_credentials',
      client_id: 'app',
      client_secret: 'secret',
    });
  });

  it('fails clearly when no admin credentials exist', async () => {
    adapter.onModuleDestroy();
    adapter = new KeycloakAdapter(makeConfig({ ADMIN_CLIENT_SECRET: '', CLIENT_SECRET: '' }));

    const error = await adapter.getUser('u1').catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(KeycloakInternalError);
    expect((error as KeycloakInternalError).details).toEqual({ reason: 'admin credentials are not configured' });
    expect(server.requests).toHaveLength(0);
  });

  it('caches the admin token until it nears expiry and shares one concurrent fetch', async () => {
    admin('GET', '/users/u1', { body: { id: 'u1' } });

    await Promise.all([adapter.getUser('u1'), adapter.getUser('u1'), adapter.getUser('u1')]);
    await adapter.getUser('u1');

    expect(server.calls('POST', TOKEN_PATH)).toHaveLength(1);
  });

  it('fetches a new admin token once the cached one is about to expire', async () => {
    serveAdminTokens(TOKEN_PATH, 5);
    admin('GET', '/users/u1', { body: { id: 'u1' } });

    await adapter.getUser('u1');
    await adapter.getUser('u1');

    expect(server.calls('POST', TOKEN_PATH)).toHaveLength(2);
  });

  it('refreshes the admin token once when the admin API rejects it', async () => {
    let calls = 0;
    admin('GET', '/users/u1', () => {
      calls += 1;
      return calls === 1 ? { status: 401, body: { error: 'HTTP 401 Unauthorized' } } : { body: { id: 'u1' } };
    });

    await expect(adapter.getUser('u1')).resolves.toMatchObject({ id: 'u1' });

    expect(server.calls('POST', TOKEN_PATH)).toHaveLength(2);
    expect(lastAdminRequest().headers['authorization']).toBe('Bearer admin-token-2');
  });

  it('reports persistently rejected admin credentials as an internal error', async () => {
    admin('GET', '/users/u1', { status: 401 });

    const error = await adapter.getUser('u1').catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(KeycloakInternalError);
    expect((error as KeycloakInternalError).code).toBe('KEYCLOAK_ERROR');
    expect(server.calls('GET', `${ADMIN}/users/u1`)).toHaveLength(2);
  });

  it('maps rejected admin client credentials at the token endpoint to an internal error', async () => {
    server.on('POST', TOKEN_PATH, { status: 401, body: { error: 'invalid_client' } });
    const first = await adapter.getUser('u1').catch((thrown: unknown) => thrown);
    expect(first).toBeInstanceOf(KeycloakInternalError);

    server.on('POST', TOKEN_PATH, { status: 400, body: { error: 'invalid_grant', error_description: 'bad' } });
    const second = await adapter.getUser('u1').catch((thrown: unknown) => thrown);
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

    const error = await adapter.getUser('u1').catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(Expected);
    expect((error as Error).cause).toMatchObject({ name: 'KeycloakHttpFailure' });
  });

  it('maps conflicts on creation to already exists', async () => {
    admin('POST', '/users', { status: 409, body: { errorMessage: 'User exists with same username' } });
    admin('POST', '/roles', { status: 409 });
    admin('POST', '/groups', { status: 409 });
    admin('POST', '/clients', { status: 409 });

    await expect(adapter.createUser({ username: 'a' })).rejects.toBeInstanceOf(KeycloakResourceExistsError);
    await expect(adapter.createRealmRole({ name: 'a' })).rejects.toBeInstanceOf(KeycloakResourceExistsError);
    await expect(adapter.createGroup('a')).rejects.toBeInstanceOf(KeycloakResourceExistsError);
    await expect(adapter.createClient({ clientId: 'a' })).rejects.toBeInstanceOf(KeycloakResourceExistsError);
  });

  it('exposes the Keycloak message for client errors only', async () => {
    admin('POST', '/users', { status: 400, body: { errorMessage: 'Password policy not met' } });

    const error = await adapter.createUser({ username: 'a' }).catch((thrown: unknown) => thrown);

    expect((error as KeycloakBadRequestError).message).toBe('Password policy not met');
  });

  it('url-encodes path segments', async () => {
    admin('GET', '/users/a%2Fb%20c', { body: { id: 'x' } });

    await expect(adapter.getUser('a/b c')).resolves.toMatchObject({ id: 'x' });
  });
});

describe('users', () => {
  it('creates a user with an initial password and returns the id from Location', async () => {
    admin('POST', '/users', { status: 201, headers: { location: `${server.url}${ADMIN}/users/new-id` } });

    const id = await adapter.createUser({
      username: 'bob',
      email: 'bob@example.com',
      password: 'pw',
      temporaryPassword: true,
      attributes: { team: ['blue'] },
      groups: ['/staff'],
    });

    expect(id).toBe('new-id');
    expect(lastAdminRequest().json).toEqual({
      enabled: true,
      username: 'bob',
      email: 'bob@example.com',
      attributes: { team: ['blue'] },
      groups: ['/staff'],
      credentials: [{ type: 'password', value: 'pw', temporary: true }],
    });
  });

  it('creates users without credentials by default and honours enabled false', async () => {
    admin('POST', '/users', { status: 201, headers: { location: `${ADMIN}/users/id-2` } });

    await adapter.createUser({ username: 'bob', enabled: false });

    expect(lastAdminRequest().json).toEqual({ enabled: false, username: 'bob' });
  });

  it('fails when the create response has no Location header', async () => {
    admin('POST', '/users', { status: 201 });

    await expect(adapter.createUser({ username: 'bob' })).rejects.toBeInstanceOf(KeycloakInternalError);
  });

  it('searches, counts and resolves users by username and email', async () => {
    admin('GET', '/users', { body: [{ id: 'u1', username: 'alice' }] });
    admin('GET', '/users/count', { body: 7 });

    const found = await adapter.searchUsers({ search: 'ali', enabled: true, first: 5, max: 10 });
    const count = await adapter.countUsers({ username: 'alice', exact: true });
    const byName = await adapter.getUserByUsername('alice');
    const byEmail = await adapter.getUserByEmail('a@b.c');

    expect(found).toHaveLength(1);
    expect(count).toBe(7);
    expect(byName.id).toBe('u1');
    expect(byEmail.id).toBe('u1');
    const queries = server.requests.filter((request) => request.path === `${ADMIN}/users`).map((r) => Object.fromEntries(r.query));
    expect(queries[0]).toEqual({ search: 'ali', enabled: 'true', first: '5', max: '10', briefRepresentation: 'false' });
    expect(queries[1]).toEqual({ username: 'alice', exact: 'true', max: '1', briefRepresentation: 'false' });
    expect(queries[2]).toEqual({ email: 'a@b.c', exact: 'true', max: '1', briefRepresentation: 'false' });
    expect(Object.fromEntries(server.calls('GET', `${ADMIN}/users/count`)[0]?.query ?? [])).toEqual({
      username: 'alice',
      exact: 'true',
    });
  });

  it('reports unknown usernames and emails as not found', async () => {
    admin('GET', '/users', { body: [] });

    await expect(adapter.getUserByUsername('ghost')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    await expect(adapter.getUserByEmail('ghost@x.y')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
  });

  it('merges updates into the current representation', async () => {
    admin('GET', '/users/u1', { body: { id: 'u1', username: 'alice', lastName: 'Liddell', enabled: true } });
    admin('PUT', '/users/u1');

    await adapter.updateUser('u1', { firstName: 'Alice' });

    expect(lastAdminRequest().method).toBe('PUT');
    expect(lastAdminRequest().json).toEqual({ id: 'u1', username: 'alice', lastName: 'Liddell', enabled: true, firstName: 'Alice' });
  });

  it('toggles enabled, sets passwords and deletes users', async () => {
    admin('GET', '/users/u1', { body: { id: 'u1', username: 'alice', enabled: true } });
    admin('PUT', '/users/u1');
    admin('PUT', '/users/u1/reset-password');
    admin('DELETE', '/users/u1');

    await adapter.disableUser('u1');
    expect(server.calls('PUT', `${ADMIN}/users/u1`).at(-1)?.json).toMatchObject({ enabled: false });
    await adapter.enableUser('u1');
    expect(server.calls('PUT', `${ADMIN}/users/u1`).at(-1)?.json).toMatchObject({ enabled: true });

    await adapter.setPassword('u1', 'pw');
    expect(lastAdminRequest().json).toEqual({ type: 'password', value: 'pw', temporary: false });
    await adapter.resetPassword('u1', 'tmp');
    expect(lastAdminRequest().json).toEqual({ type: 'password', value: 'tmp', temporary: true });

    await adapter.deleteUser('u1');
    expect(lastAdminRequest().method).toBe('DELETE');
  });

  it('lists and deletes credentials', async () => {
    admin('GET', '/users/u1/credentials', { body: [{ id: 'c1', type: 'password' }] });
    admin('DELETE', '/users/u1/credentials/c1');

    expect(await adapter.getUserCredentials('u1')).toEqual([{ id: 'c1', type: 'password' }]);
    await adapter.deleteUserCredential('u1', 'c1');
    expect(lastAdminRequest().path).toBe(`${ADMIN}/users/u1/credentials/c1`);
  });

  it('returns empty lists when Keycloak returns nothing', async () => {
    admin('GET', '/users', { status: 200 });
    admin('GET', '/users/count', { status: 200 });

    expect(await adapter.searchUsers()).toEqual([]);
    expect(await adapter.countUsers()).toBe(0);
  });
});

describe('sessions', () => {
  it('lists user sessions, logs users out and deletes sessions', async () => {
    admin('GET', '/users/u1/sessions', { body: [{ id: 's1' }] });
    admin('POST', '/users/u1/logout');
    admin('DELETE', '/sessions/s1');

    expect(await adapter.getUserSessions('u1')).toEqual([{ id: 's1' }]);
    await adapter.logoutUser('u1');
    expect(lastAdminRequest().method).toBe('POST');
    await adapter.deleteSession('s1');
    expect(lastAdminRequest().path).toBe(`${ADMIN}/sessions/s1`);
  });

  it('lists client sessions by client id', async () => {
    admin('GET', '/clients', { body: [{ id: 'uuid-1', clientId: 'app' }] });
    admin('GET', '/clients/uuid-1/user-sessions', { body: [{ id: 's1' }] });

    expect(await adapter.getClientSessions('app', 0, 20)).toEqual([{ id: 's1' }]);
    expect(Object.fromEntries(lastAdminRequest().query)).toEqual({ first: '0', max: '20' });
  });
});

describe('roles', () => {
  it('manages realm roles', async () => {
    admin('GET', '/roles', { body: [{ name: 'admin' }] });
    admin('GET', '/roles/admin', { body: { id: 'r1', name: 'admin' } });
    admin('POST', '/roles', { status: 201 });
    admin('DELETE', '/roles/admin');

    expect(await adapter.listRealmRoles('adm')).toEqual([{ name: 'admin' }]);
    expect(Object.fromEntries(server.calls('GET', `${ADMIN}/roles`)[0]?.query ?? [])).toEqual({ search: 'adm' });
    expect(await adapter.getRealmRole('admin')).toEqual({ id: 'r1', name: 'admin' });
    await adapter.createRealmRole({ name: 'editor', description: 'x' });
    expect(server.calls('POST', `${ADMIN}/roles`)[0]?.json).toEqual({ name: 'editor', description: 'x' });
    await adapter.deleteRealmRole('admin');
    expect(lastAdminRequest().method).toBe('DELETE');
  });

  it('manages client roles by client id and caches the client uuid', async () => {
    admin('GET', '/clients', { body: [{ id: 'uuid-1', clientId: 'app' }, { id: 'uuid-2', clientId: 'app-other' }] });
    admin('GET', '/clients/uuid-1/roles', { body: [{ name: 'reader' }] });
    admin('POST', '/clients/uuid-1/roles', { status: 201 });
    admin('DELETE', '/clients/uuid-1/roles/reader');

    expect(await adapter.listClientRoles('app')).toEqual([{ name: 'reader' }]);
    await adapter.createClientRole('app', { name: 'writer' });
    await adapter.deleteClientRole('app', 'reader');

    expect(server.calls('GET', `${ADMIN}/clients`)).toHaveLength(1);
  });

  it('reports an unknown client as not found', async () => {
    admin('GET', '/clients', { body: [{ id: 'uuid-2', clientId: 'app-other' }] });

    await expect(adapter.listClientRoles('app')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
  });

  it('reads role mappings', async () => {
    admin('GET', '/users/u1/role-mappings', {
      body: {
        realmMappings: [{ name: 'user' }, { name: 'admin' }],
        clientMappings: { app: { id: 'uuid-1', client: 'app', mappings: [{ name: 'reader' }] } },
      },
    });

    expect(await adapter.getUserRoles('u1')).toEqual({ realmRoles: ['user', 'admin'], clientRoles: { app: ['reader'] } });

    admin('GET', '/users/u1/role-mappings', { body: {} });
    expect(await adapter.getUserRoles('u1')).toEqual({ realmRoles: [], clientRoles: {} });
  });

  it('assigns and unassigns realm roles using their representations', async () => {
    admin('GET', '/roles/admin', { body: { id: 'r1', name: 'admin' } });
    admin('GET', '/roles/user', { body: { id: 'r2', name: 'user' } });
    admin('POST', '/users/u1/role-mappings/realm');
    admin('DELETE', '/users/u1/role-mappings/realm');

    await adapter.assignRealmRoles('u1', ['admin', 'user']);
    expect(lastAdminRequest().method).toBe('POST');
    expect(lastAdminRequest().json).toEqual([{ id: 'r1', name: 'admin' }, { id: 'r2', name: 'user' }]);

    await adapter.unassignRealmRoles('u1', ['admin']);
    expect(lastAdminRequest().method).toBe('DELETE');
    expect(lastAdminRequest().json).toEqual([{ id: 'r1', name: 'admin' }]);
  });

  it('does not touch mappings when a role does not exist', async () => {
    admin('GET', '/roles/ghost', { status: 404, body: { error: 'Could not find role' } });

    await expect(adapter.assignRealmRoles('u1', ['ghost'])).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    expect(server.requests.some((request) => request.method === 'POST' && request.path.includes('role-mappings'))).toBe(false);
  });

  it('assigns and unassigns client roles', async () => {
    admin('GET', '/clients', { body: [{ id: 'uuid-1', clientId: 'app' }] });
    admin('GET', '/clients/uuid-1/roles/reader', { body: { id: 'cr1', name: 'reader' } });
    admin('POST', '/users/u1/role-mappings/clients/uuid-1');
    admin('DELETE', '/users/u1/role-mappings/clients/uuid-1');

    await adapter.assignClientRoles('u1', 'app', ['reader']);
    expect(lastAdminRequest().json).toEqual([{ id: 'cr1', name: 'reader' }]);
    await adapter.unassignClientRoles('u1', 'app', ['reader']);
    expect(lastAdminRequest().method).toBe('DELETE');
  });
});

describe('groups', () => {
  it('creates top-level and nested groups', async () => {
    admin('POST', '/groups', { status: 201, headers: { location: `${ADMIN}/groups/g1` } });
    admin('POST', '/groups/g1/children', { status: 201, headers: { location: `${ADMIN}/groups/g2` } });

    expect(await adapter.createGroup('staff')).toBe('g1');
    expect(await adapter.createGroup('eng', 'g1')).toBe('g2');
    expect(lastAdminRequest().json).toEqual({ name: 'eng' });
  });

  it('lists, reads, updates and deletes groups', async () => {
    admin('GET', '/groups', { body: [{ id: 'g1', name: 'staff', path: '/staff' }] });
    admin('GET', '/groups/g1', { body: { id: 'g1', name: 'staff', path: '/staff' } });
    admin('PUT', '/groups/g1');
    admin('DELETE', '/groups/g1');

    expect(await adapter.listGroups({ search: 'sta', first: 0, max: 5, exact: false })).toHaveLength(1);
    expect(Object.fromEntries(server.calls('GET', `${ADMIN}/groups`)[0]?.query ?? [])).toEqual({
      search: 'sta',
      first: '0',
      max: '5',
      exact: 'false',
    });
    expect((await adapter.getGroup('g1')).name).toBe('staff');
    await adapter.updateGroup('g1', { attributes: { tier: ['gold'] } });
    expect(lastAdminRequest().json).toEqual({ id: 'g1', name: 'staff', path: '/staff', attributes: { tier: ['gold'] } });
    await adapter.deleteGroup('g1');
    expect(lastAdminRequest().method).toBe('DELETE');
  });

  it('manages membership', async () => {
    admin('GET', '/groups/g1/members', { body: [{ id: 'u1' }] });
    admin('PUT', '/users/u1/groups/g1');
    admin('DELETE', '/users/u1/groups/g1');
    admin('GET', '/users/u1/groups', { body: [{ id: 'g1' }] });

    expect(await adapter.getGroupMembers('g1', 0, 10)).toEqual([{ id: 'u1' }]);
    await adapter.addUserToGroup('u1', 'g1');
    expect(lastAdminRequest().method).toBe('PUT');
    await adapter.removeUserFromGroup('u1', 'g1');
    expect(lastAdminRequest().method).toBe('DELETE');
    expect(await adapter.getUserGroups('u1')).toEqual([{ id: 'g1' }]);
  });

  it('maps realm roles onto groups', async () => {
    admin('GET', '/roles/admin', { body: { id: 'r1', name: 'admin' } });
    admin('POST', '/groups/g1/role-mappings/realm');
    admin('DELETE', '/groups/g1/role-mappings/realm');

    await adapter.assignGroupRealmRoles('g1', ['admin']);
    expect(lastAdminRequest().json).toEqual([{ id: 'r1', name: 'admin' }]);
    await adapter.unassignGroupRealmRoles('g1', ['admin']);
    expect(lastAdminRequest().method).toBe('DELETE');
  });
});

describe('required actions and emails', () => {
  it('sets and adds required actions on the user', async () => {
    admin('GET', '/users/u1', { body: { id: 'u1', username: 'alice', requiredActions: ['VERIFY_EMAIL'] } });
    admin('PUT', '/users/u1');

    await adapter.setRequiredActions('u1', ['UPDATE_PASSWORD']);
    expect(lastAdminRequest().json).toMatchObject({ requiredActions: ['UPDATE_PASSWORD'] });

    await adapter.addRequiredActions('u1', ['UPDATE_PASSWORD', 'VERIFY_EMAIL']);
    expect(lastAdminRequest().json).toMatchObject({ requiredActions: ['VERIFY_EMAIL', 'UPDATE_PASSWORD'] });
  });

  it('lists and updates required action providers', async () => {
    admin('GET', '/authentication/required-actions', { body: [{ alias: 'VERIFY_EMAIL' }] });
    admin('GET', '/authentication/required-actions/VERIFY_EMAIL', { body: { alias: 'VERIFY_EMAIL', enabled: true, priority: 1 } });
    admin('PUT', '/authentication/required-actions/VERIFY_EMAIL');

    expect(await adapter.listRequiredActionProviders()).toEqual([{ alias: 'VERIFY_EMAIL' }]);
    await adapter.updateRequiredActionProvider('VERIFY_EMAIL', { defaultAction: true });
    expect(lastAdminRequest().json).toEqual({ alias: 'VERIFY_EMAIL', enabled: true, priority: 1, defaultAction: true });
  });

  it('sends action and verification emails with their options', async () => {
    admin('PUT', '/users/u1/execute-actions-email');
    admin('PUT', '/users/u1/send-verify-email');

    await adapter.executeActionsEmail('u1', ['UPDATE_PASSWORD', 'VERIFY_EMAIL'], {
      clientId: 'app',
      redirectUri: 'http://cb',
      lifespanSeconds: 600,
    });
    expect(lastAdminRequest().json).toEqual(['UPDATE_PASSWORD', 'VERIFY_EMAIL']);
    expect(Object.fromEntries(lastAdminRequest().query)).toEqual({ client_id: 'app', redirect_uri: 'http://cb', lifespan: '600' });

    await adapter.sendPasswordResetEmail('u1');
    expect(lastAdminRequest().json).toEqual(['UPDATE_PASSWORD']);

    await adapter.sendVerifyEmail('u1', { clientId: 'app' });
    expect(lastAdminRequest().path).toBe(`${ADMIN}/users/u1/send-verify-email`);
    expect(Object.fromEntries(lastAdminRequest().query)).toEqual({ client_id: 'app' });
  });

  it('maps a mail server failure to an internal error', async () => {
    admin('PUT', '/users/u1/execute-actions-email', { status: 500, body: { errorMessage: 'Failed to send email' } });

    const error = await adapter.sendPasswordResetEmail('u1').catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(KeycloakInternalError);
    expect((error as KeycloakInternalError).details).toEqual({ status: 500 });
  });
});

describe('clients', () => {
  it('lists, reads and creates clients', async () => {
    admin('GET', '/clients', { body: [{ id: 'uuid-1', clientId: 'app' }] });
    admin('GET', '/clients/uuid-1', { body: { id: 'uuid-1', clientId: 'app' } });
    admin('POST', '/clients', { status: 201, headers: { location: `${ADMIN}/clients/uuid-9` } });

    expect(await adapter.listClients({ clientId: 'ap', search: true, first: 0, max: 5 })).toHaveLength(1);
    expect(Object.fromEntries(server.calls('GET', `${ADMIN}/clients`)[0]?.query ?? [])).toEqual({
      clientId: 'ap',
      search: 'true',
      first: '0',
      max: '5',
    });
    expect((await adapter.getClient('uuid-1')).clientId).toBe('app');
    expect((await adapter.getClientByClientId('app')).id).toBe('uuid-1');
    expect(await adapter.createClient({ clientId: 'new', publicClient: true })).toBe('uuid-9');
    expect(lastAdminRequest().json).toEqual({ clientId: 'new', publicClient: true });
  });

  it('updates and deletes clients and forgets the cached uuid', async () => {
    admin('GET', '/clients', { body: [{ id: 'uuid-1', clientId: 'app' }] });
    admin('GET', '/clients/uuid-1', { body: { id: 'uuid-1', clientId: 'app', enabled: true } });
    admin('PUT', '/clients/uuid-1');
    admin('DELETE', '/clients/uuid-1');
    admin('GET', '/clients/uuid-1/roles', { body: [] });

    await adapter.listClientRoles('app');
    await adapter.updateClient('uuid-1', { description: 'new' });
    expect(lastAdminRequest().json).toEqual({ id: 'uuid-1', clientId: 'app', enabled: true, description: 'new' });
    await adapter.listClientRoles('app');
    await adapter.deleteClient('uuid-1');
    await adapter.listClientRoles('app');

    expect(server.calls('GET', `${ADMIN}/clients`)).toHaveLength(3);
  });

  it('reads and regenerates secrets and reads the service account', async () => {
    admin('GET', '/clients/uuid-1/client-secret', { body: { type: 'secret', value: 'old' } });
    admin('POST', '/clients/uuid-1/client-secret', { body: { type: 'secret', value: 'new' } });
    admin('GET', '/clients/uuid-1/service-account-user', { body: { id: 'sa', username: 'service-account-app' } });

    expect(await adapter.getClientSecret('uuid-1')).toBe('old');
    expect(await adapter.regenerateClientSecret('uuid-1')).toBe('new');
    expect((await adapter.getServiceAccountUser('uuid-1')).username).toBe('service-account-app');
  });

  it('returns an empty secret when the client has none', async () => {
    admin('GET', '/clients/uuid-1/client-secret', { body: { type: 'secret' } });

    expect(await adapter.getClientSecret('uuid-1')).toBe('');
  });
});

describe('realm', () => {
  it('reads and updates the realm and lists keys', async () => {
    admin('GET', '', { body: { realm: 'r', enabled: true } });
    admin('PUT', '');
    admin('GET', '/keys', { body: { keys: [{ kid: 'k1', algorithm: 'RS256' }] } });

    expect(await adapter.getRealm()).toEqual({ realm: 'r', enabled: true });
    await adapter.updateRealm({ displayName: 'R' });
    expect(lastAdminRequest().json).toEqual({ displayName: 'R' });
    expect(await adapter.getRealmKeys()).toEqual([{ kid: 'k1', algorithm: 'RS256' }]);
  });

  it('reads and clears brute force state', async () => {
    admin('GET', '/attack-detection/brute-force/users/u1', { body: { numFailures: 3, disabled: false } });
    admin('DELETE', '/attack-detection/brute-force/users/u1');

    expect((await adapter.getBruteForceStatus('u1')).numFailures).toBe(3);
    await adapter.clearBruteForce('u1');
    expect(lastAdminRequest().method).toBe('DELETE');
  });
});
