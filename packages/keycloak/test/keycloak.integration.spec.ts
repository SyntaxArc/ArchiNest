import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AuthenticatedUser,
  KeycloakAdapter,
  KeycloakBadRequestError,
  KeycloakConfigSection,
  KeycloakInsufficientPermissionsError,
  KeycloakInvalidCredentialsError,
  KeycloakInvalidTokenError,
  KeycloakResourceExistsError,
  KeycloakResourceNotFoundError,
} from '../src/index.js';

const serverUrl = process.env['ARCHINEST_TEST_KEYCLOAK_URL'];

function baseConfig(url: string): KeycloakConfigSection {
  const config = new KeycloakConfigSection();
  config.SERVER_URL = url;
  config.REALM = 'archinest';
  config.CLIENT_ID = 'archinest-app';
  config.CLIENT_SECRET = 'app-secret';
  config.ADMIN_REALM = 'archinest';
  config.ADMIN_CLIENT_ID = 'archinest-admin';
  config.ADMIN_CLIENT_SECRET = 'admin-secret';
  return config;
}

describe.skipIf(serverUrl === undefined)('KeycloakAdapter against a real Keycloak', () => {
  let keycloak: KeycloakAdapter;
  const suffix = Date.now().toString(36);
  const username = `bob-${suffix}`;
  let userId = '';

  beforeAll(() => {
    keycloak = new KeycloakAdapter(baseConfig(serverUrl as string));
  });

  afterAll(() => {
    keycloak.onModuleDestroy();
  });

  describe('openid flows', () => {
    it('reports healthy and exposes discovery and JWKS', async () => {
      const health = await keycloak.check();
      expect(health.status).toBe('up');
      expect(health.issuer).toBe(`${serverUrl}/realms/archinest`);
      expect((await keycloak.getJwks()).keys.length).toBeGreaterThan(0);
      expect((await keycloak.getWellKnownConfiguration())['jwks_uri']).toBeTypeOf('string');
    });

    it('reports down for an unreachable server', async () => {
      const config = baseConfig('http://127.0.0.1:9');
      config.MAX_RETRIES = 0;
      config.TIMEOUT_SECONDS = 2;
      const offline = new KeycloakAdapter(config);
      expect((await offline.check()).status).toBe('down');
      offline.onModuleDestroy();
    });

    it('issues a password token that verifies locally into an AuthenticatedUser', async () => {
      const tokens = await keycloak.getToken('alice', 'alice-pass');
      const user = await keycloak.verifyToken(tokens.accessToken);

      expect(user).toBeInstanceOf(AuthenticatedUser);
      expect(user.username).toBe('alice');
      expect(user.email).toBe('alice@example.com');
      expect(user.actorId).toBe(user.sub);
      expect(user.realmRoles).toContain('user');
      expect(user.clientRoles['archinest-app']).toEqual(['reports:read']);
      expect(user.hasScope('email')).toBe(true);
      expect(user.sessionId).toBeTypeOf('string');
    });

    it('maps wrong credentials to an unauthenticated error', async () => {
      await expect(keycloak.getToken('alice', 'wrong')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
    });

    it('rejects a tampered token and a garbage token', async () => {
      const tokens = await keycloak.getToken('alice', 'alice-pass');
      const tampered = `${tokens.accessToken.slice(0, -4)}AAAA`;
      await expect(keycloak.verifyToken(tampered)).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
      await expect(keycloak.verifyToken('not-a-jwt')).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    });

    it('rejects an ID token used as a bearer token', async () => {
      const tokens = await keycloak.getToken('alice', 'alice-pass', { scope: 'openid' });
      expect(tokens.idToken).toBeTypeOf('string');
      await expect(keycloak.verifyToken(tokens.idToken as string)).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    });

    it('enforces the issuer', async () => {
      const config = baseConfig(serverUrl as string);
      config.EXPECTED_ISSUER = 'http://elsewhere/realms/archinest';
      const strict = new KeycloakAdapter(config);
      const tokens = await keycloak.getToken('alice', 'alice-pass');
      await expect(strict.verifyToken(tokens.accessToken)).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
      strict.onModuleDestroy();
    });

    it('returns userinfo and an active introspection', async () => {
      const tokens = await keycloak.getToken('alice', 'alice-pass', { scope: 'openid' });
      expect((await keycloak.getUserInfo(tokens.accessToken)).sub).toBeTypeOf('string');
      const introspection = await keycloak.introspectToken(tokens.accessToken);
      expect(introspection.active).toBe(true);
      expect(introspection.username).toBe('alice');
      await expect(keycloak.getUserInfo('garbage')).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
      const withoutOpenid = await keycloak.getToken('alice', 'alice-pass');
      await expect(keycloak.getUserInfo(withoutOpenid.accessToken)).rejects.toBeInstanceOf(
        KeycloakInsufficientPermissionsError,
      );
    });

    it('refreshes, then logout invalidates the session and remote verification notices', async () => {
      const first = await keycloak.getToken('alice', 'alice-pass');
      const second = await keycloak.refreshToken(first.refreshToken as string);
      expect(second.accessToken).not.toBe(first.accessToken);
      expect((await keycloak.verifyToken(second.accessToken, { remote: true })).username).toBe('alice');

      await keycloak.logout(second.refreshToken as string);

      await expect(keycloak.refreshToken(second.refreshToken as string)).rejects.toBeInstanceOf(
        KeycloakInvalidCredentialsError,
      );
      expect((await keycloak.introspectToken(second.accessToken)).active).toBe(false);
      await expect(keycloak.verifyToken(second.accessToken, { remote: true })).rejects.toBeInstanceOf(
        KeycloakInvalidTokenError,
      );
      await expect(keycloak.verifyToken(second.accessToken)).resolves.toBeInstanceOf(AuthenticatedUser);
    });

    it('revokes a refresh token', async () => {
      const tokens = await keycloak.getToken('alice', 'alice-pass');
      await keycloak.revokeToken(tokens.refreshToken as string, 'refresh_token');
      await expect(keycloak.refreshToken(tokens.refreshToken as string)).rejects.toBeInstanceOf(
        KeycloakInvalidCredentialsError,
      );
    });

    it('issues client credentials tokens', async () => {
      const tokens = await keycloak.getClientCredentialsToken();
      const user = await keycloak.verifyToken(tokens.accessToken);
      expect(user.username).toBe('service-account-archinest-app');
    });

    it('exchanges a token for another audience', async () => {
      const subject = await keycloak.getToken('alice', 'alice-pass');
      const exchanged = await keycloak.exchangeToken(subject.accessToken, { audience: 'archinest-exchange-target' });
      const claims = (await keycloak.verifyToken(exchanged.accessToken)).claims;
      expect([claims['aud']].flat()).toContain('archinest-exchange-target');
    });

    it('rejects a bad exchange as a client error', async () => {
      const subject = await keycloak.getToken('alice', 'alice-pass');
      await expect(keycloak.exchangeToken(subject.accessToken, { audience: 'no-such-client' })).rejects.toBeInstanceOf(
        KeycloakBadRequestError,
      );
    });
  });

  describe('users', () => {
    it('creates, reads, searches, counts and updates a user', async () => {
      userId = await keycloak.createUser({
        username,
        email: `${username}@example.com`,
        firstName: 'Bob',
        lastName: 'Builder',
        password: 'Initial-pass-1',
        attributes: { team: ['blue'] },
      });
      expect(userId).toMatch(/^[0-9a-f-]{36}$/);

      const user = await keycloak.getUser(userId);
      expect(user.username).toBe(username);
      expect(user.enabled).toBe(true);
      expect((await keycloak.getUserByUsername(username)).id).toBe(userId);
      expect((await keycloak.getUserByEmail(`${username}@example.com`)).id).toBe(userId);
      expect((await keycloak.searchUsers({ search: username })).map((found) => found.id)).toEqual([userId]);
      expect(await keycloak.countUsers({ username, exact: true })).toBe(1);

      await keycloak.updateUser(userId, { firstName: 'Robert', attributes: { team: ['red'] } });
      const updated = await keycloak.getUser(userId);
      expect(updated.firstName).toBe('Robert');
      expect(updated.lastName).toBe('Builder');
      expect(updated.attributes?.['team']).toEqual(['red']);
    });

    it('maps duplicates and missing users', async () => {
      await expect(keycloak.createUser({ username })).rejects.toBeInstanceOf(KeycloakResourceExistsError);
      await expect(keycloak.getUser('00000000-0000-0000-0000-000000000000')).rejects.toBeInstanceOf(
        KeycloakResourceNotFoundError,
      );
      await expect(keycloak.getUserByUsername('nobody-here')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    });

    it('sets and resets passwords and toggles enabled', async () => {
      await keycloak.setPassword(userId, 'Second-pass-2');
      await expect(keycloak.getToken(username, 'Second-pass-2')).resolves.toHaveProperty('accessToken');
      await expect(keycloak.getToken(username, 'Initial-pass-1')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);

      await keycloak.disableUser(userId);
      expect((await keycloak.getUser(userId)).enabled).toBe(false);
      await expect(keycloak.getToken(username, 'Second-pass-2')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);

      await keycloak.enableUser(userId);
      await expect(keycloak.getToken(username, 'Second-pass-2')).resolves.toHaveProperty('accessToken');

      await keycloak.resetPassword(userId, 'Temporary-pass-3');
      expect((await keycloak.getUserCredentials(userId)).some((credential) => credential.type === 'password')).toBe(true);
    });

    it('lists and ends sessions', async () => {
      await keycloak.setPassword(userId, 'Second-pass-2');
      const tokens = await keycloak.getToken(username, 'Second-pass-2');
      const sessions = await keycloak.getUserSessions(userId);
      expect(sessions.length).toBeGreaterThanOrEqual(1);
      expect((await keycloak.getClientSessions('archinest-app')).some((session) => session.userId === userId)).toBe(true);

      const sessionId = (await keycloak.verifyToken(tokens.accessToken)).sessionId as string;
      expect(sessions.map((session) => session.id)).toContain(sessionId);
      await keycloak.deleteSession(sessionId);
      expect((await keycloak.introspectToken(tokens.accessToken)).active).toBe(false);

      await keycloak.getToken(username, 'Second-pass-2');
      await keycloak.logoutUser(userId);
      expect(await keycloak.getUserSessions(userId)).toEqual([]);
    });

    it('manages required actions and reports action emails without SMTP as a server-side failure', async () => {
      await keycloak.setRequiredActions(userId, ['UPDATE_PROFILE']);
      await keycloak.addRequiredActions(userId, ['VERIFY_EMAIL', 'UPDATE_PROFILE']);
      expect((await keycloak.getUser(userId)).requiredActions?.sort()).toEqual(['UPDATE_PROFILE', 'VERIFY_EMAIL']);

      const providers = await keycloak.listRequiredActionProviders();
      expect(providers.some((provider) => provider.alias === 'UPDATE_PASSWORD')).toBe(true);
      await keycloak.updateRequiredActionProvider('CONFIGURE_TOTP', { enabled: true, defaultAction: false });

      await expect(keycloak.sendPasswordResetEmail(userId)).rejects.toSatisfy(
        (error: unknown) => error instanceof Error && 'httpStatus' in error,
      );
      await expect(keycloak.sendVerifyEmail(userId)).rejects.toSatisfy(
        (error: unknown) => error instanceof Error && 'httpStatus' in error,
      );
      await keycloak.setRequiredActions(userId, []);
    });

    it('reads and clears brute force state', async () => {
      await expect(keycloak.getToken(username, 'wrong')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
      expect((await keycloak.getBruteForceStatus(userId)).numFailures).toBeGreaterThanOrEqual(1);
      await keycloak.clearBruteForce(userId);
      expect((await keycloak.getBruteForceStatus(userId)).numFailures).toBe(0);
    });
  });

  describe('roles and groups', () => {
    const roleName = `role-${suffix}`;
    const clientRole = `client-role-${suffix}`;

    it('creates and lists realm and client roles', async () => {
      await keycloak.createRealmRole({ name: roleName, description: 'temporary' });
      await expect(keycloak.createRealmRole({ name: roleName })).rejects.toBeInstanceOf(KeycloakResourceExistsError);
      expect((await keycloak.getRealmRole(roleName)).description).toBe('temporary');
      expect((await keycloak.listRealmRoles(roleName)).map((role) => role.name)).toEqual([roleName]);

      await keycloak.createClientRole('archinest-app', { name: clientRole });
      expect((await keycloak.listClientRoles('archinest-app')).map((role) => role.name)).toContain(clientRole);
    });

    it('assigns and unassigns realm and client roles', async () => {
      await keycloak.assignRealmRoles(userId, [roleName, 'user']);
      await keycloak.assignClientRoles(userId, 'archinest-app', [clientRole]);
      const mappings = await keycloak.getUserRoles(userId);
      expect(mappings.realmRoles).toEqual(expect.arrayContaining([roleName, 'user']));
      expect(mappings.clientRoles['archinest-app']).toEqual([clientRole]);

      await keycloak.setPassword(userId, 'Second-pass-2');
      const tokens = await keycloak.getToken(username, 'Second-pass-2');
      const user = await keycloak.verifyToken(tokens.accessToken);
      expect(user.hasRole(roleName)).toBe(true);
      expect(user.hasClientRole('archinest-app', clientRole)).toBe(true);

      await keycloak.unassignRealmRoles(userId, [roleName]);
      await keycloak.unassignClientRoles(userId, 'archinest-app', [clientRole]);
      const after = await keycloak.getUserRoles(userId);
      expect(after.realmRoles).not.toContain(roleName);
      expect(after.clientRoles['archinest-app'] ?? []).toEqual([]);
    });

    it('maps unknown roles and clients to not found', async () => {
      await expect(keycloak.assignRealmRoles(userId, ['no-such-role'])).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
      await expect(keycloak.listClientRoles('no-such-client')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    });

    it('manages groups, membership and group roles', async () => {
      const groupId = await keycloak.createGroup(`group-${suffix}`);
      const childId = await keycloak.createGroup('child', groupId);
      await expect(keycloak.createGroup(`group-${suffix}`)).rejects.toBeInstanceOf(KeycloakResourceExistsError);

      await keycloak.updateGroup(groupId, { attributes: { tier: ['gold'] } });
      const group = await keycloak.getGroup(groupId);
      expect(group.attributes?.['tier']).toEqual(['gold']);
      expect((await keycloak.listGroups({ search: `group-${suffix}` })).map((found) => found.id)).toContain(groupId);

      await keycloak.addUserToGroup(userId, groupId);
      expect((await keycloak.getGroupMembers(groupId)).map((member) => member.id)).toEqual([userId]);
      expect((await keycloak.getUserGroups(userId)).map((found) => found.id)).toEqual([groupId]);

      await keycloak.assignGroupRealmRoles(groupId, [roleName]);
      const tokens = await keycloak.getToken(username, 'Second-pass-2');
      expect((await keycloak.verifyToken(tokens.accessToken)).hasRole(roleName)).toBe(true);
      await keycloak.unassignGroupRealmRoles(groupId, [roleName]);

      await keycloak.removeUserFromGroup(userId, groupId);
      expect(await keycloak.getGroupMembers(groupId)).toEqual([]);
      await keycloak.deleteGroup(childId);
      await keycloak.deleteGroup(groupId);
      await expect(keycloak.getGroup(groupId)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    });

    it('deletes roles', async () => {
      await keycloak.deleteClientRole('archinest-app', clientRole);
      await keycloak.deleteRealmRole(roleName);
      await expect(keycloak.getRealmRole(roleName)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    });
  });

  describe('clients and realm', () => {
    it('manages a client and its secret', async () => {
      const clientId = `client-${suffix}`;
      const id = await keycloak.createClient({
        clientId,
        publicClient: false,
        serviceAccountsEnabled: true,
        secret: 'initial-secret',
      });
      await expect(keycloak.createClient({ clientId })).rejects.toBeInstanceOf(KeycloakResourceExistsError);

      expect((await keycloak.getClientByClientId(clientId)).id).toBe(id);
      expect((await keycloak.listClients({ clientId })).map((client) => client.id)).toEqual([id]);
      expect(await keycloak.getClientSecret(id)).toBe('initial-secret');
      const regenerated = await keycloak.regenerateClientSecret(id);
      expect(regenerated).not.toBe('initial-secret');
      expect(await keycloak.getClientSecret(id)).toBe(regenerated);
      expect((await keycloak.getServiceAccountUser(id)).username).toBe(`service-account-${clientId}`);

      await keycloak.updateClient(id, { description: 'updated' });
      expect((await keycloak.getClient(id)).description).toBe('updated');

      await keycloak.deleteClient(id);
      await expect(keycloak.getClient(id)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    });

    it('reads the realm and its keys', async () => {
      const realm = await keycloak.getRealm();
      expect(realm.realm).toBe('archinest');
      await keycloak.updateRealm({ displayName: 'ArchiNest test realm' });
      expect((await keycloak.getRealm()).displayName).toBe('ArchiNest test realm');
      expect((await keycloak.getRealmKeys()).some((key) => key.algorithm === 'RS256')).toBe(true);
    });
  });

  describe('admin credentials', () => {
    it('works with the master admin user and password grant', async () => {
      const config = baseConfig(serverUrl as string);
      config.ADMIN_REALM = 'master';
      config.ADMIN_CLIENT_ID = 'admin-cli';
      config.ADMIN_CLIENT_SECRET = '';
      config.ADMIN_USERNAME = 'admin';
      config.ADMIN_PASSWORD = 'admin';
      const viaMaster = new KeycloakAdapter(config);
      expect((await viaMaster.getRealm()).realm).toBe('archinest');
      viaMaster.onModuleDestroy();
    });

    it('reports rejected admin credentials as an internal failure', async () => {
      const config = baseConfig(serverUrl as string);
      config.ADMIN_CLIENT_SECRET = 'wrong';
      const broken = new KeycloakAdapter(config);
      await expect(broken.getRealm()).rejects.toMatchObject({ code: 'KEYCLOAK_ERROR', httpStatus: 500 });
      broken.onModuleDestroy();
    });
  });

  describe('cleanup', () => {
    it('deletes the user', async () => {
      await keycloak.deleteUser(userId);
      await expect(keycloak.getUser(userId)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    });
  });
});
