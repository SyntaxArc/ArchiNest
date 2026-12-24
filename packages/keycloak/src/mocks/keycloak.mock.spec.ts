import {
  KeycloakInsufficientPermissionsError,
  KeycloakInvalidCredentialsError,
  KeycloakInvalidTokenError,
  KeycloakResourceExistsError,
  KeycloakResourceNotFoundError,
  KeycloakTokenExpiredError,
} from '@archinest/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { KeycloakPort } from '../ports/keycloak.port.js';
import { KeycloakMock } from './keycloak.mock.js';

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

    const user = await mock.oidc.verifyToken(token);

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

    await expect(mock.oidc.verifyToken(await mock.issueToken({ expiresInSeconds: -5 }))).rejects.toBeInstanceOf(KeycloakTokenExpiredError);
    await expect(mock.oidc.verifyToken(await other.issueToken({}))).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    await expect(mock.oidc.verifyToken(await mock.issueToken({ issuer: 'http://x/realms/y' }))).rejects.toBeInstanceOf(
      KeycloakInvalidTokenError,
    );
    await expect(mock.oidc.verifyToken(await mock.issueToken({ type: 'Refresh' }))).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    await expect(mock.oidc.verifyToken('nope')).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    await expect(mock.oidc.verifyToken(await mock.issueToken({}), { audience: 'api' })).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
  });

  it('serves JWKS, discovery and health', async () => {
    expect((await mock.oidc.getJwks()).keys).toHaveLength(1);
    expect((await mock.oidc.getWellKnownConfiguration())['issuer']).toBe(mock.issuer);
    expect((await mock.check()).status).toBe('up');
    mock.setHealthy(false);
    expect((await mock.check()).status).toBe('down');
    expect(await mock.realms.listKeys()).toHaveLength(1);
  });

  it('supports the password flow, refresh rotation, logout and introspection', async () => {
    const id = await mock.users.create({ username: 'alice', password: 'pw', email: 'a@b.c' });
    await mock.roles.createRealm({ name: 'user' });
    await mock.roleMappings.assignRealmRoles(id, ['user']);

    const tokens = await mock.oidc.getToken('alice', 'pw', { scope: 'openid email' });
    const user = await mock.oidc.verifyToken(tokens.accessToken);
    expect(user.sub).toBe(id);
    expect(user.hasRealmRole('user')).toBe(true);
    expect(user.scopes).toEqual(['openid', 'email']);
    expect((await mock.oidc.introspectToken(tokens.accessToken)).active).toBe(true);
    expect((await mock.oidc.getUserInfo(tokens.accessToken)).sub).toBe(id);

    const refreshed = await mock.oidc.refreshToken(tokens.refreshToken as string);
    await expect(mock.oidc.refreshToken(tokens.refreshToken as string)).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);

    await mock.oidc.logout(refreshed.refreshToken as string);
    expect((await mock.oidc.introspectToken(refreshed.accessToken)).active).toBe(false);
    await expect(mock.oidc.verifyToken(refreshed.accessToken, { remote: true })).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    await expect(mock.oidc.verifyToken(refreshed.accessToken)).resolves.toBeDefined();
    await expect(mock.oidc.logout('unknown')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
  });

  it('rejects wrong passwords and disabled users and counts failures', async () => {
    const id = await mock.users.create({ username: 'alice', password: 'pw' });

    await expect(mock.oidc.getToken('alice', 'bad')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
    await expect(mock.oidc.getToken('nobody', 'pw')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
    expect((await mock.attackDetection.getStatus(id)).numFailures).toBe(1);
    await mock.attackDetection.clear(id);
    expect((await mock.attackDetection.getStatus(id)).numFailures).toBe(0);

    await mock.users.disable(id);
    await expect(mock.oidc.getToken('alice', 'pw')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
    await mock.users.enable(id);
    await expect(mock.oidc.getToken('alice', 'pw')).resolves.toBeDefined();
  });

  it('issues client credentials tokens and authorization code tokens', async () => {
    const id = await mock.users.create({ username: 'alice' });

    const service = await mock.oidc.getClientCredentialsToken({ scope: 'a b' });
    expect((await mock.oidc.verifyToken(service.accessToken)).scopes).toEqual(['a', 'b']);
    expect((await mock.oidc.verifyToken((await mock.oidc.getClientCredentialsToken()).accessToken)).scopes).toEqual(['openid']);

    const coded = await mock.oidc.getTokenFromCode(id, 'http://cb');
    expect((await mock.oidc.verifyToken(coded.accessToken)).sub).toBe(id);
    await expect(mock.oidc.getTokenFromCode('bad', 'http://cb')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
  });

  it('exchanges tokens for another audience and impersonates users', async () => {
    const id = await mock.users.create({ username: 'bob', password: 'pw' });
    const subject = await mock.oidc.getToken('bob', 'pw');

    const audience = await mock.oidc.exchangeToken(subject.accessToken, { audience: 'other' });
    expect((await mock.oidc.verifyToken(audience.accessToken)).claims['aud']).toBe('other');
    expect((await mock.oidc.verifyToken(audience.accessToken)).username).toBe('bob');

    const scoped = await mock.oidc.exchangeToken(subject.accessToken, { scope: 'x y' });
    expect((await mock.oidc.verifyToken(scoped.accessToken)).scopes).toEqual(['x', 'y']);

    const service = await mock.oidc.getClientCredentialsToken();
    const byId = await mock.oidc.exchangeToken(service.accessToken, { requestedSubject: id });
    const byName = await mock.oidc.exchangeToken(service.accessToken, { requestedSubject: 'bob' });
    expect((await mock.oidc.verifyToken(byId.accessToken)).sub).toBe(id);
    expect((await mock.oidc.verifyToken(byName.accessToken)).sub).toBe(id);
    await expect(mock.oidc.exchangeToken(service.accessToken, { requestedSubject: 'ghost' })).rejects.toBeInstanceOf(
      KeycloakResourceNotFoundError,
    );
  });

  it('revokes access tokens and refresh tokens', async () => {
    await mock.users.create({ username: 'bob', password: 'pw' });
    const tokens = await mock.oidc.getToken('bob', 'pw');

    await mock.oidc.revokeToken(tokens.accessToken);
    expect((await mock.oidc.introspectToken(tokens.accessToken)).active).toBe(false);
    await mock.oidc.revokeToken(tokens.refreshToken as string, 'refresh_token');
    await expect(mock.oidc.refreshToken(tokens.refreshToken as string)).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
    expect((await mock.oidc.introspectToken('garbage')).active).toBe(false);
  });

  it('rejects userinfo for invalid tokens', async () => {
    await expect(mock.oidc.getUserInfo('garbage')).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
  });

  it('can be reset', async () => {
    await mock.users.create({ username: 'bob' });
    await mock.roles.createRealm({ name: 'r' });

    mock.reset();

    expect(await mock.users.search()).toEqual([]);
    expect(await mock.roles.listRealm()).toEqual([]);
  });
});

describe('KeycloakMock users', () => {
  it('creates, finds, searches, counts, updates and deletes users', async () => {
    const id = await mock.users.create({ username: 'Alice', email: 'Alice@Example.com', firstName: 'Al', lastName: 'Ice' });
    await mock.users.create({ username: 'bob', email: 'bob@example.com' });

    expect((await mock.users.get(id)).username).toBe('alice');
    expect((await mock.users.getByUsername('ALICE')).id).toBe(id);
    expect((await mock.users.getByEmail('alice@example.com')).id).toBe(id);
    expect(await mock.users.count()).toBe(2);
    expect(await mock.users.search({ search: 'ice' })).toHaveLength(1);
    expect(await mock.users.search({ username: 'o', exact: false })).toHaveLength(1);
    expect(await mock.users.search({ username: 'o', exact: true })).toHaveLength(0);
    expect(await mock.users.search({ firstName: 'Al', lastName: 'Ice', enabled: true })).toHaveLength(1);
    expect(await mock.users.search({ first: 1, max: 5 })).toHaveLength(1);

    await mock.users.update(id, { firstName: 'Alicia' });
    expect((await mock.users.get(id)).firstName).toBe('Alicia');

    await mock.users.delete(id);
    await expect(mock.users.get(id)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    await expect(mock.users.delete(id)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    await expect(mock.users.getByUsername('alice')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    await expect(mock.users.getByEmail('alice@example.com')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
  });

  it('rejects duplicate usernames and emails', async () => {
    await mock.users.create({ username: 'alice', email: 'a@b.c' });

    await expect(mock.users.create({ username: 'ALICE' })).rejects.toBeInstanceOf(KeycloakResourceExistsError);
    await expect(mock.users.create({ username: 'other', email: 'a@b.c' })).rejects.toBeInstanceOf(KeycloakResourceExistsError);
  });

  it('manages passwords and credentials', async () => {
    const id = await mock.users.create({ username: 'alice' });
    expect(await mock.users.listCredentials(id)).toEqual([]);

    await mock.users.setPassword(id, 'one');
    await expect(mock.oidc.getToken('alice', 'one')).resolves.toBeDefined();
    await mock.users.resetPassword(id, 'two');
    await expect(mock.oidc.getToken('alice', 'one')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
    expect(await mock.users.listCredentials(id)).toHaveLength(1);

    await expect(mock.users.deleteCredential(id, 'nope')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    await mock.users.deleteCredential(id, `${id}-password`);
    expect(await mock.users.listCredentials(id)).toEqual([]);
  });

  it('lists and ends sessions', async () => {
    const id = await mock.users.create({ username: 'alice', password: 'pw' });
    const first = await mock.oidc.getToken('alice', 'pw');
    await mock.oidc.getToken('alice', 'pw');

    const sessions = await mock.sessions.listForUser(id);
    expect(sessions).toHaveLength(2);
    expect(await mock.sessions.listForClient('app')).toHaveLength(2);
    expect(await mock.sessions.listForClient('app', 0, 1)).toHaveLength(1);

    const sessionId = (await mock.oidc.verifyToken(first.accessToken)).sessionId as string;
    await mock.sessions.delete(sessionId);
    await expect(mock.sessions.delete(sessionId)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    expect((await mock.oidc.introspectToken(first.accessToken)).active).toBe(false);
    expect(await mock.sessions.listForUser(id)).toHaveLength(1);

    await mock.sessions.logoutUser(id);
    expect(await mock.sessions.listForUser(id)).toEqual([]);
    await expect(mock.sessions.listForClient('ghost')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
  });

  it('ends sessions when the user is deleted', async () => {
    const id = await mock.users.create({ username: 'alice', password: 'pw' });
    const tokens = await mock.oidc.getToken('alice', 'pw');

    await mock.users.delete(id);

    expect((await mock.oidc.introspectToken(tokens.accessToken)).active).toBe(false);
  });

  it('tracks required actions and records emails', async () => {
    const id = await mock.users.create({ username: 'alice', email: 'a@b.c' });
    const noMail = await mock.users.create({ username: 'bob' });

    await mock.requiredActions.setForUser(id, ['UPDATE_PROFILE']);
    await mock.requiredActions.addForUser(id, ['UPDATE_PROFILE', 'VERIFY_EMAIL']);
    expect((await mock.users.get(id)).requiredActions).toEqual(['UPDATE_PROFILE', 'VERIFY_EMAIL']);

    await mock.requiredActions.sendPasswordResetEmail(id);
    await mock.requiredActions.sendVerifyEmail(id);
    expect(mock.sentEmails).toEqual([
      { userId: id, kind: 'execute-actions', actions: ['UPDATE_PASSWORD'] },
      { userId: id, kind: 'verify-email', actions: ['VERIFY_EMAIL'] },
    ]);
    await expect(mock.requiredActions.executeActionsEmail(noMail, ['UPDATE_PASSWORD'])).rejects.toBeInstanceOf(KeycloakInsufficientPermissionsError);
    await expect(mock.requiredActions.sendVerifyEmail(noMail)).rejects.toBeInstanceOf(KeycloakInsufficientPermissionsError);
  });

  it('lists and updates required action providers', async () => {
    expect((await mock.requiredActions.listProviders()).map((provider) => provider.alias)).toContain('VERIFY_EMAIL');
    await mock.requiredActions.updateProvider('VERIFY_EMAIL', { defaultAction: true, enabled: false });
    const provider = (await mock.requiredActions.listProviders()).find((candidate) => candidate.alias === 'VERIFY_EMAIL');
    expect(provider).toMatchObject({ defaultAction: true, enabled: false });
    await expect(mock.requiredActions.updateProvider('NOPE', {})).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
  });
});

describe('KeycloakMock roles, groups and clients', () => {
  it('manages realm roles and their assignment', async () => {
    const id = await mock.users.create({ username: 'alice', password: 'pw' });
    await mock.roles.createRealm({ name: 'admin' });
    await mock.roles.createRealm({ name: 'user' });

    await expect(mock.roles.createRealm({ name: 'admin' }, false)).rejects.toBeInstanceOf(KeycloakResourceExistsError);
    expect((await mock.roles.listRealm('adm')).map((role) => role.name)).toEqual(['admin']);
    expect((await mock.roles.getRealm('user')).name).toBe('user');

    await mock.roleMappings.assignRealmRoles(id, ['admin', 'user']);
    expect((await mock.roleMappings.getForUser(id)).realmRoles).toEqual(['admin', 'user']);
    await mock.roleMappings.unassignRealmRoles(id, ['user']);
    expect((await mock.roleMappings.getForUser(id)).realmRoles).toEqual(['admin']);
    await expect(mock.roleMappings.assignRealmRoles(id, ['ghost'])).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    await expect(mock.roleMappings.unassignRealmRoles(id, ['ghost'])).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);

    await mock.roles.deleteRealm('admin');
    expect((await mock.roleMappings.getForUser(id)).realmRoles).toEqual([]);
    await expect(mock.roles.getRealm('admin')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
  });

  it('manages client roles and their assignment', async () => {
    const id = await mock.users.create({ username: 'alice', password: 'pw' });
    await mock.roles.createClient('app', { name: 'reader' });
    await expect(mock.roles.createClient('app', { name: 'reader' }, false)).rejects.toBeInstanceOf(KeycloakResourceExistsError);
    await expect(mock.roles.createClient('ghost', { name: 'x' })).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    expect((await mock.roles.listClient('app')).map((role) => role.name)).toEqual(['reader']);

    await mock.roleMappings.assignClientRoles(id, 'app', ['reader']);
    expect((await mock.roleMappings.getForUser(id)).clientRoles).toEqual({ app: ['reader'] });
    const user = await mock.oidc.verifyToken((await mock.oidc.getToken('alice', 'pw')).accessToken);
    expect(user.hasClientRole('app', 'reader')).toBe(true);
    await expect(mock.roleMappings.assignClientRoles(id, 'app', ['ghost'])).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);

    await mock.roleMappings.unassignClientRoles(id, 'app', ['reader']);
    expect((await mock.roleMappings.getForUser(id)).clientRoles).toEqual({});
    await expect(mock.roleMappings.unassignClientRoles(id, 'app', ['ghost'])).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);

    await mock.roleMappings.assignClientRoles(id, 'app', ['reader']);
    await mock.roles.deleteClient('app', 'reader');
    expect((await mock.roleMappings.getForUser(id)).clientRoles).toEqual({});
    await expect(mock.roles.deleteClient('app', 'reader')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
  });

  it('manages groups, hierarchy, membership and inherited roles', async () => {
    const id = await mock.users.create({ username: 'alice', password: 'pw' });
    await mock.roles.createRealm({ name: 'staff-role' });
    const staff = await mock.groups.create('staff');
    const eng = await mock.groups.create('eng', staff);

    await expect(mock.groups.create('staff')).rejects.toBeInstanceOf(KeycloakResourceExistsError);
    await expect(mock.groups.create('x', 'ghost')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    expect((await mock.groups.get(eng)).path).toBe('/staff/eng');
    expect((await mock.groups.get(staff)).subGroups?.map((group) => group.id)).toEqual([eng]);
    expect((await mock.groups.list()).map((group) => group.id)).toEqual([staff]);
    expect(await mock.groups.list({ search: 'zzz' })).toEqual([]);

    await mock.groups.update(eng, { name: 'platform', attributes: { tier: ['1'] } });
    expect((await mock.groups.get(eng)).path).toBe('/staff/platform');
    expect((await mock.groups.get(eng)).attributes).toEqual({ tier: ['1'] });

    await mock.groups.addUser(id, staff);
    expect((await mock.groups.listMembers(staff)).map((user) => user.id)).toEqual([id]);
    expect((await mock.groups.listForUser(id)).map((group) => group.id)).toEqual([staff]);

    await mock.roleMappings.assignGroupRealmRoles(staff, ['staff-role']);
    expect((await mock.oidc.verifyToken((await mock.oidc.getToken('alice', 'pw')).accessToken)).hasRealmRole('staff-role')).toBe(true);
    await mock.roleMappings.unassignGroupRealmRoles(staff, ['staff-role']);
    expect((await mock.oidc.verifyToken((await mock.oidc.getToken('alice', 'pw')).accessToken)).hasRealmRole('staff-role')).toBe(false);

    await mock.groups.removeUser(id, staff);
    expect(await mock.groups.listMembers(staff)).toEqual([]);

    await mock.groups.addUser(id, eng);
    await mock.groups.delete(staff);
    await expect(mock.groups.get(eng)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    expect(await mock.groups.listForUser(id)).toEqual([]);
  });

  it('creates users into groups by path', async () => {
    await mock.groups.create('staff');
    const id = await mock.users.create({ username: 'alice', groups: ['/staff'] });

    expect((await mock.groups.listForUser(id)).map((group) => group.path)).toEqual(['/staff']);
    await expect(mock.users.create({ username: 'bob', groups: ['/ghost'] })).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
  });

  it('manages clients and secrets', async () => {
    const id = await mock.clients.create({ clientId: 'web', serviceAccountsEnabled: true });
    await expect(mock.clients.create({ clientId: 'web' }, false)).rejects.toBeInstanceOf(KeycloakResourceExistsError);

    expect((await mock.clients.getByClientId('web')).id).toBe(id);
    expect((await mock.clients.list({ clientId: 'we', search: true })).map((client) => client.id)).toEqual([id]);
    expect(await mock.clients.list({ clientId: 'we' })).toEqual([]);
    expect(await mock.clients.list({ first: 0, max: 1 })).toHaveLength(1);

    const secret = await mock.clients.getSecret(id);
    expect(await mock.clients.regenerateSecret(id)).not.toBe(secret);
    await mock.clients.update(id, { description: 'd' });
    expect((await mock.clients.get(id)).description).toBe('d');
    expect((await mock.clients.getServiceAccountUser(id)).username).toBe('service-account-web');

    const plain = await mock.clients.create({ clientId: 'plain', serviceAccountsEnabled: false });
    await expect(mock.clients.getServiceAccountUser(plain)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);

    await mock.clients.delete(id);
    await expect(mock.clients.get(id)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    await expect(mock.clients.delete(id)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    await expect(mock.clients.getByClientId('web')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
  });

  it('stores the secret passed when creating a client', async () => {
    const id = await mock.clients.create({ clientId: 'given', secret: 'chosen-secret' });

    expect(await mock.clients.getSecret(id)).toBe('chosen-secret');
    expect(await mock.clients.get(id)).not.toHaveProperty('secret');
  });

  it('rejects a token without a subject with the domain error', async () => {
    const token = await mock.issueToken({ omitSubject: true });

    await expect(mock.oidc.verifyToken(token)).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
  });

  it('reads and updates the realm', async () => {
    await mock.realms.update({ displayName: 'Demo', realm: 'ignored' });

    expect(await mock.realms.get()).toEqual({ realm: 'demo', enabled: true, displayName: 'Demo' });
  });
});
