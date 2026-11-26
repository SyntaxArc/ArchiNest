import { beforeEach, describe, expect, it } from 'vitest';
import {
  KeycloakInsufficientPermissionsError,
  KeycloakInvalidCredentialsError,
  KeycloakInvalidTokenError,
  KeycloakResourceExistsError,
  KeycloakResourceNotFoundError,
  KeycloakTokenExpiredError,
} from './keycloak.errors.js';
import { KeycloakMock } from './keycloak.mock.js';
import { KeycloakPort } from './keycloak.port.js';

let mock: KeycloakMock;

beforeEach(() => {
  mock = new KeycloakMock({ realm: 'demo', clientId: 'app' });
});

describe('KeycloakMock tokens', () => {
  it('is a KeycloakPort', () => {
    expect(mock).toBeInstanceOf(KeycloakPort);
  });

  it('issues signed tokens that verify into an AuthenticatedUser', async () => {
    const token = await mock.issueToken({
      sub: 'u1',
      username: 'alice',
      email: 'a@b.c',
      name: 'Alice',
      givenName: 'Al',
      familyName: 'Ice',
      realmRoles: ['user'],
      clientRoles: { app: ['reader'] },
      scopes: ['openid', 'email'],
      audience: 'api',
    });

    const user = await mock.verifyToken(token);

    expect(user.sub).toBe('u1');
    expect(user.username).toBe('alice');
    expect(user.email).toBe('a@b.c');
    expect(user.emailVerified).toBe(true);
    expect(user.name).toBe('Alice');
    expect(user.realmRoles).toEqual(['user']);
    expect(user.hasClientRole('app', 'reader')).toBe(true);
    expect(user.scopes).toEqual(['openid', 'email']);
    expect(user.claims['aud']).toBe('api');
    expect(user.claims['iss']).toBe('http://keycloak.mock/realms/demo');
  });

  it('rejects expired, foreign, tampered and non-bearer tokens', async () => {
    const other = new KeycloakMock({ realm: 'demo' });

    await expect(mock.verifyToken(await mock.issueToken({ expiresInSeconds: -5 }))).rejects.toBeInstanceOf(KeycloakTokenExpiredError);
    await expect(mock.verifyToken(await other.issueToken({}))).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    await expect(mock.verifyToken(await mock.issueToken({ issuer: 'http://x/realms/y' }))).rejects.toBeInstanceOf(
      KeycloakInvalidTokenError,
    );
    await expect(mock.verifyToken(await mock.issueToken({ type: 'Refresh' }))).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    await expect(mock.verifyToken('nope')).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    await expect(mock.verifyToken(await mock.issueToken({}), { audience: 'api' })).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
  });

  it('serves JWKS, discovery and health', async () => {
    expect((await mock.getJwks()).keys).toHaveLength(1);
    expect((await mock.getWellKnownConfiguration())['issuer']).toBe(mock.issuer);
    expect((await mock.check()).status).toBe('up');
    mock.setHealthy(false);
    expect((await mock.check()).status).toBe('down');
    expect(await mock.getRealmKeys()).toHaveLength(1);
  });

  it('supports the password flow, refresh rotation, logout and introspection', async () => {
    const id = await mock.createUser({ username: 'alice', password: 'pw', email: 'a@b.c' });
    await mock.createRealmRole({ name: 'user' });
    await mock.assignRealmRoles(id, ['user']);

    const tokens = await mock.getToken('alice', 'pw', { scope: 'openid email' });
    const user = await mock.verifyToken(tokens.accessToken);
    expect(user.sub).toBe(id);
    expect(user.hasRealmRole('user')).toBe(true);
    expect(user.scopes).toEqual(['openid', 'email']);
    expect((await mock.introspectToken(tokens.accessToken)).active).toBe(true);
    expect((await mock.getUserInfo(tokens.accessToken)).sub).toBe(id);

    const refreshed = await mock.refreshToken(tokens.refreshToken as string);
    await expect(mock.refreshToken(tokens.refreshToken as string)).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);

    await mock.logout(refreshed.refreshToken as string);
    expect((await mock.introspectToken(refreshed.accessToken)).active).toBe(false);
    await expect(mock.verifyToken(refreshed.accessToken, { remote: true })).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    await expect(mock.verifyToken(refreshed.accessToken)).resolves.toBeDefined();
    await expect(mock.logout('unknown')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
  });

  it('rejects wrong passwords and disabled users and counts failures', async () => {
    const id = await mock.createUser({ username: 'alice', password: 'pw' });

    await expect(mock.getToken('alice', 'bad')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
    await expect(mock.getToken('nobody', 'pw')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
    expect((await mock.getBruteForceStatus(id)).numFailures).toBe(1);
    await mock.clearBruteForce(id);
    expect((await mock.getBruteForceStatus(id)).numFailures).toBe(0);

    await mock.disableUser(id);
    await expect(mock.getToken('alice', 'pw')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
    await mock.enableUser(id);
    await expect(mock.getToken('alice', 'pw')).resolves.toBeDefined();
  });

  it('issues client credentials tokens and authorization code tokens', async () => {
    const id = await mock.createUser({ username: 'alice' });

    const service = await mock.getClientCredentialsToken({ scope: 'a b' });
    expect((await mock.verifyToken(service.accessToken)).scopes).toEqual(['a', 'b']);
    expect((await mock.verifyToken((await mock.getClientCredentialsToken()).accessToken)).scopes).toEqual(['openid']);

    const coded = await mock.getTokenFromCode(id, 'http://cb');
    expect((await mock.verifyToken(coded.accessToken)).sub).toBe(id);
    await expect(mock.getTokenFromCode('bad', 'http://cb')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
  });

  it('exchanges tokens for another audience and impersonates users', async () => {
    const id = await mock.createUser({ username: 'bob', password: 'pw' });
    const subject = await mock.getToken('bob', 'pw');

    const audience = await mock.exchangeToken(subject.accessToken, { audience: 'other' });
    expect((await mock.verifyToken(audience.accessToken)).claims['aud']).toBe('other');
    expect((await mock.verifyToken(audience.accessToken)).username).toBe('bob');

    const scoped = await mock.exchangeToken(subject.accessToken, { scope: 'x y' });
    expect((await mock.verifyToken(scoped.accessToken)).scopes).toEqual(['x', 'y']);

    const service = await mock.getClientCredentialsToken();
    const byId = await mock.exchangeToken(service.accessToken, { requestedSubject: id });
    const byName = await mock.exchangeToken(service.accessToken, { requestedSubject: 'bob' });
    expect((await mock.verifyToken(byId.accessToken)).sub).toBe(id);
    expect((await mock.verifyToken(byName.accessToken)).sub).toBe(id);
    await expect(mock.exchangeToken(service.accessToken, { requestedSubject: 'ghost' })).rejects.toBeInstanceOf(
      KeycloakResourceNotFoundError,
    );
  });

  it('revokes access tokens and refresh tokens', async () => {
    await mock.createUser({ username: 'bob', password: 'pw' });
    const tokens = await mock.getToken('bob', 'pw');

    await mock.revokeToken(tokens.accessToken);
    expect((await mock.introspectToken(tokens.accessToken)).active).toBe(false);
    await mock.revokeToken(tokens.refreshToken as string, 'refresh_token');
    await expect(mock.refreshToken(tokens.refreshToken as string)).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
    expect((await mock.introspectToken('garbage')).active).toBe(false);
  });

  it('rejects userinfo for invalid tokens', async () => {
    await expect(mock.getUserInfo('garbage')).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
  });

  it('can be reset', async () => {
    await mock.createUser({ username: 'bob' });
    await mock.createRealmRole({ name: 'r' });

    mock.reset();

    expect(await mock.searchUsers()).toEqual([]);
    expect(await mock.listRealmRoles()).toEqual([]);
  });
});

describe('KeycloakMock users', () => {
  it('creates, finds, searches, counts, updates and deletes users', async () => {
    const id = await mock.createUser({ username: 'Alice', email: 'Alice@Example.com', firstName: 'Al', lastName: 'Ice' });
    await mock.createUser({ username: 'bob', email: 'bob@example.com' });

    expect((await mock.getUser(id)).username).toBe('alice');
    expect((await mock.getUserByUsername('ALICE')).id).toBe(id);
    expect((await mock.getUserByEmail('alice@example.com')).id).toBe(id);
    expect(await mock.countUsers()).toBe(2);
    expect(await mock.searchUsers({ search: 'ice' })).toHaveLength(1);
    expect(await mock.searchUsers({ username: 'o', exact: false })).toHaveLength(1);
    expect(await mock.searchUsers({ username: 'o', exact: true })).toHaveLength(0);
    expect(await mock.searchUsers({ firstName: 'Al', lastName: 'Ice', enabled: true })).toHaveLength(1);
    expect(await mock.searchUsers({ first: 1, max: 5 })).toHaveLength(1);

    await mock.updateUser(id, { firstName: 'Alicia' });
    expect((await mock.getUser(id)).firstName).toBe('Alicia');

    await mock.deleteUser(id);
    await expect(mock.getUser(id)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    await expect(mock.deleteUser(id)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    await expect(mock.getUserByUsername('alice')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    await expect(mock.getUserByEmail('alice@example.com')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
  });

  it('rejects duplicate usernames and emails', async () => {
    await mock.createUser({ username: 'alice', email: 'a@b.c' });

    await expect(mock.createUser({ username: 'ALICE' })).rejects.toBeInstanceOf(KeycloakResourceExistsError);
    await expect(mock.createUser({ username: 'other', email: 'a@b.c' })).rejects.toBeInstanceOf(KeycloakResourceExistsError);
  });

  it('manages passwords and credentials', async () => {
    const id = await mock.createUser({ username: 'alice' });
    expect(await mock.getUserCredentials(id)).toEqual([]);

    await mock.setPassword(id, 'one');
    await expect(mock.getToken('alice', 'one')).resolves.toBeDefined();
    await mock.resetPassword(id, 'two');
    await expect(mock.getToken('alice', 'one')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
    expect(await mock.getUserCredentials(id)).toHaveLength(1);

    await expect(mock.deleteUserCredential(id, 'nope')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    await mock.deleteUserCredential(id, `${id}-password`);
    expect(await mock.getUserCredentials(id)).toEqual([]);
  });

  it('lists and ends sessions', async () => {
    const id = await mock.createUser({ username: 'alice', password: 'pw' });
    const first = await mock.getToken('alice', 'pw');
    await mock.getToken('alice', 'pw');

    const sessions = await mock.getUserSessions(id);
    expect(sessions).toHaveLength(2);
    expect(await mock.getClientSessions('app')).toHaveLength(2);
    expect(await mock.getClientSessions('app', 0, 1)).toHaveLength(1);

    const sessionId = (await mock.verifyToken(first.accessToken)).sessionId as string;
    await mock.deleteSession(sessionId);
    await expect(mock.deleteSession(sessionId)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    expect((await mock.introspectToken(first.accessToken)).active).toBe(false);
    expect(await mock.getUserSessions(id)).toHaveLength(1);

    await mock.logoutUser(id);
    expect(await mock.getUserSessions(id)).toEqual([]);
    await expect(mock.getClientSessions('ghost')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
  });

  it('ends sessions when the user is deleted', async () => {
    const id = await mock.createUser({ username: 'alice', password: 'pw' });
    const tokens = await mock.getToken('alice', 'pw');

    await mock.deleteUser(id);

    expect((await mock.introspectToken(tokens.accessToken)).active).toBe(false);
  });

  it('tracks required actions and records emails', async () => {
    const id = await mock.createUser({ username: 'alice', email: 'a@b.c' });
    const noMail = await mock.createUser({ username: 'bob' });

    await mock.setRequiredActions(id, ['UPDATE_PROFILE']);
    await mock.addRequiredActions(id, ['UPDATE_PROFILE', 'VERIFY_EMAIL']);
    expect((await mock.getUser(id)).requiredActions).toEqual(['UPDATE_PROFILE', 'VERIFY_EMAIL']);

    await mock.sendPasswordResetEmail(id);
    await mock.sendVerifyEmail(id);
    expect(mock.sentEmails).toEqual([
      { userId: id, kind: 'execute-actions', actions: ['UPDATE_PASSWORD'] },
      { userId: id, kind: 'verify-email', actions: ['VERIFY_EMAIL'] },
    ]);
    await expect(mock.executeActionsEmail(noMail, ['UPDATE_PASSWORD'])).rejects.toBeInstanceOf(KeycloakInsufficientPermissionsError);
    await expect(mock.sendVerifyEmail(noMail)).rejects.toBeInstanceOf(KeycloakInsufficientPermissionsError);
  });

  it('lists and updates required action providers', async () => {
    expect((await mock.listRequiredActionProviders()).map((provider) => provider.alias)).toContain('VERIFY_EMAIL');
    await mock.updateRequiredActionProvider('VERIFY_EMAIL', { defaultAction: true, enabled: false });
    const provider = (await mock.listRequiredActionProviders()).find((candidate) => candidate.alias === 'VERIFY_EMAIL');
    expect(provider).toMatchObject({ defaultAction: true, enabled: false });
    await expect(mock.updateRequiredActionProvider('NOPE', {})).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
  });
});

describe('KeycloakMock roles, groups and clients', () => {
  it('manages realm roles and their assignment', async () => {
    const id = await mock.createUser({ username: 'alice', password: 'pw' });
    await mock.createRealmRole({ name: 'admin' });
    await mock.createRealmRole({ name: 'user' });

    await expect(mock.createRealmRole({ name: 'admin' })).rejects.toBeInstanceOf(KeycloakResourceExistsError);
    expect((await mock.listRealmRoles('adm')).map((role) => role.name)).toEqual(['admin']);
    expect((await mock.getRealmRole('user')).name).toBe('user');

    await mock.assignRealmRoles(id, ['admin', 'user']);
    expect((await mock.getUserRoles(id)).realmRoles).toEqual(['admin', 'user']);
    await mock.unassignRealmRoles(id, ['user']);
    expect((await mock.getUserRoles(id)).realmRoles).toEqual(['admin']);
    await expect(mock.assignRealmRoles(id, ['ghost'])).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    await expect(mock.unassignRealmRoles(id, ['ghost'])).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);

    await mock.deleteRealmRole('admin');
    expect((await mock.getUserRoles(id)).realmRoles).toEqual([]);
    await expect(mock.getRealmRole('admin')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
  });

  it('manages client roles and their assignment', async () => {
    const id = await mock.createUser({ username: 'alice', password: 'pw' });
    await mock.createClientRole('app', { name: 'reader' });
    await expect(mock.createClientRole('app', { name: 'reader' })).rejects.toBeInstanceOf(KeycloakResourceExistsError);
    await expect(mock.createClientRole('ghost', { name: 'x' })).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    expect((await mock.listClientRoles('app')).map((role) => role.name)).toEqual(['reader']);

    await mock.assignClientRoles(id, 'app', ['reader']);
    expect((await mock.getUserRoles(id)).clientRoles).toEqual({ app: ['reader'] });
    const user = await mock.verifyToken((await mock.getToken('alice', 'pw')).accessToken);
    expect(user.hasClientRole('app', 'reader')).toBe(true);
    await expect(mock.assignClientRoles(id, 'app', ['ghost'])).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);

    await mock.unassignClientRoles(id, 'app', ['reader']);
    expect((await mock.getUserRoles(id)).clientRoles).toEqual({});
    await expect(mock.unassignClientRoles(id, 'app', ['ghost'])).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);

    await mock.assignClientRoles(id, 'app', ['reader']);
    await mock.deleteClientRole('app', 'reader');
    expect((await mock.getUserRoles(id)).clientRoles).toEqual({});
    await expect(mock.deleteClientRole('app', 'reader')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
  });

  it('manages groups, hierarchy, membership and inherited roles', async () => {
    const id = await mock.createUser({ username: 'alice', password: 'pw' });
    await mock.createRealmRole({ name: 'staff-role' });
    const staff = await mock.createGroup('staff');
    const eng = await mock.createGroup('eng', staff);

    await expect(mock.createGroup('staff')).rejects.toBeInstanceOf(KeycloakResourceExistsError);
    await expect(mock.createGroup('x', 'ghost')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    expect((await mock.getGroup(eng)).path).toBe('/staff/eng');
    expect((await mock.getGroup(staff)).subGroups?.map((group) => group.id)).toEqual([eng]);
    expect((await mock.listGroups()).map((group) => group.id)).toEqual([staff]);
    expect(await mock.listGroups({ search: 'zzz' })).toEqual([]);

    await mock.updateGroup(eng, { name: 'platform', attributes: { tier: ['1'] } });
    expect((await mock.getGroup(eng)).path).toBe('/staff/platform');
    expect((await mock.getGroup(eng)).attributes).toEqual({ tier: ['1'] });

    await mock.addUserToGroup(id, staff);
    expect((await mock.getGroupMembers(staff)).map((user) => user.id)).toEqual([id]);
    expect((await mock.getUserGroups(id)).map((group) => group.id)).toEqual([staff]);

    await mock.assignGroupRealmRoles(staff, ['staff-role']);
    expect((await mock.verifyToken((await mock.getToken('alice', 'pw')).accessToken)).hasRealmRole('staff-role')).toBe(true);
    await mock.unassignGroupRealmRoles(staff, ['staff-role']);
    expect((await mock.verifyToken((await mock.getToken('alice', 'pw')).accessToken)).hasRealmRole('staff-role')).toBe(false);

    await mock.removeUserFromGroup(id, staff);
    expect(await mock.getGroupMembers(staff)).toEqual([]);

    await mock.addUserToGroup(id, eng);
    await mock.deleteGroup(staff);
    await expect(mock.getGroup(eng)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    expect(await mock.getUserGroups(id)).toEqual([]);
  });

  it('creates users into groups by path', async () => {
    await mock.createGroup('staff');
    const id = await mock.createUser({ username: 'alice', groups: ['/staff'] });

    expect((await mock.getUserGroups(id)).map((group) => group.path)).toEqual(['/staff']);
    await expect(mock.createUser({ username: 'bob', groups: ['/ghost'] })).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
  });

  it('manages clients and secrets', async () => {
    const id = await mock.createClient({ clientId: 'web', serviceAccountsEnabled: true });
    await expect(mock.createClient({ clientId: 'web' })).rejects.toBeInstanceOf(KeycloakResourceExistsError);

    expect((await mock.getClientByClientId('web')).id).toBe(id);
    expect((await mock.listClients({ clientId: 'we', search: true })).map((client) => client.id)).toEqual([id]);
    expect(await mock.listClients({ clientId: 'we' })).toEqual([]);
    expect(await mock.listClients({ first: 0, max: 1 })).toHaveLength(1);

    const secret = await mock.getClientSecret(id);
    expect(await mock.regenerateClientSecret(id)).not.toBe(secret);
    await mock.updateClient(id, { description: 'd' });
    expect((await mock.getClient(id)).description).toBe('d');
    expect((await mock.getServiceAccountUser(id)).username).toBe('service-account-web');

    const plain = await mock.createClient({ clientId: 'plain' });
    await expect(mock.getServiceAccountUser(plain)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);

    await mock.deleteClient(id);
    await expect(mock.getClient(id)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    await expect(mock.deleteClient(id)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    await expect(mock.getClientByClientId('web')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
  });

  it('reads and updates the realm', async () => {
    await mock.updateRealm({ displayName: 'Demo', realm: 'ignored' });

    expect(await mock.getRealm()).toEqual({ realm: 'demo', enabled: true, displayName: 'Demo' });
  });
});
