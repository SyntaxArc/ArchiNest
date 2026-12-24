import 'reflect-metadata';
import {
  KeycloakBadRequestError,
  KeycloakConfigSection,
  KeycloakInsufficientPermissionsError,
  KeycloakInvalidCredentialsError,
  KeycloakInvalidTokenError,
  KeycloakResourceExistsError,
  KeycloakResourceNotFoundError,
} from '@archinest/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AuthenticatedUser,
  KeycloakAdapter,
} from '../src/index.js';
import { keycloakServer } from '../../../test-support/index.js';

const keycloakContainer = await keycloakServer();
const serverUrl = keycloakContainer?.value;

afterAll(async () => {
  await keycloakContainer?.stop();
});

function baseConfig(url: string): KeycloakConfigSection {
  const config = new KeycloakConfigSection();
  config.SERVER_URL = url;
  config.REALM_NAME = 'archinest';
  config.CLIENT_ID = 'archinest-app';
  config.CLIENT_SECRET_KEY = 'app-secret';
  config.ADMIN.IS_ENABLED = true;
  config.ADMIN.REALM_NAME = 'archinest';
  config.ADMIN.CLIENT_ID = 'archinest-admin';
  config.ADMIN.CLIENT_SECRET_KEY = 'admin-secret';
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
      expect((await keycloak.oidc.getJwks()).keys.length).toBeGreaterThan(0);
      expect((await keycloak.oidc.getWellKnownConfiguration())['jwks_uri']).toBeTypeOf('string');
    });

    it('reports down for an unreachable server', async () => {
      const config = baseConfig('http://127.0.0.1:9');
      config.MAX_RETRIES = 0;
      config.TIMEOUT = 2;
      const offline = new KeycloakAdapter(config);
      expect((await offline.check()).status).toBe('down');
      offline.onModuleDestroy();
    });

    it('issues a password token that verifies locally into an AuthenticatedUser', async () => {
      const tokens = await keycloak.oidc.getToken('alice', 'alice-pass');
      const user = await keycloak.oidc.verifyToken(tokens.accessToken);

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
      await expect(keycloak.oidc.getToken('alice', 'wrong')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
    });

    it('rejects a tampered token and a garbage token', async () => {
      const tokens = await keycloak.oidc.getToken('alice', 'alice-pass');
      const tampered = `${tokens.accessToken.slice(0, -4)}AAAA`;
      await expect(keycloak.oidc.verifyToken(tampered)).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
      await expect(keycloak.oidc.verifyToken('not-a-jwt')).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    });

    it('rejects an ID token used as a bearer token', async () => {
      const tokens = await keycloak.oidc.getToken('alice', 'alice-pass', { scope: 'openid' });
      expect(tokens.idToken).toBeTypeOf('string');
      await expect(keycloak.oidc.verifyToken(tokens.idToken as string)).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
    });

    it('enforces the issuer', async () => {
      const config = baseConfig(serverUrl as string);
      config.TOKEN_VALIDATION.EXPECTED_ISSUER = 'http://elsewhere/realms/archinest';
      const strict = new KeycloakAdapter(config);
      const tokens = await keycloak.oidc.getToken('alice', 'alice-pass');
      await expect(strict.oidc.verifyToken(tokens.accessToken)).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
      strict.onModuleDestroy();
    });

    it('returns userinfo and an active introspection', async () => {
      const tokens = await keycloak.oidc.getToken('alice', 'alice-pass');
      expect((await keycloak.oidc.getUserInfo(tokens.accessToken)).sub).toBeTypeOf('string');
      const introspection = await keycloak.oidc.introspectToken(tokens.accessToken);
      expect(introspection.active).toBe(true);
      expect(introspection.username).toBe('alice');
      await expect(keycloak.oidc.getUserInfo('garbage')).rejects.toBeInstanceOf(KeycloakInvalidTokenError);
      const withoutOpenid = await keycloak.oidc.getToken('alice', 'alice-pass', { scope: 'email' });
      await expect(keycloak.oidc.getUserInfo(withoutOpenid.accessToken)).rejects.toBeInstanceOf(
        KeycloakInsufficientPermissionsError,
      );
    });

    it('refreshes, then logout invalidates the session and remote verification notices', async () => {
      const first = await keycloak.oidc.getToken('alice', 'alice-pass');
      const second = await keycloak.oidc.refreshToken(first.refreshToken as string);
      expect(second.accessToken).not.toBe(first.accessToken);
      expect((await keycloak.oidc.verifyToken(second.accessToken, { remote: true })).username).toBe('alice');

      await keycloak.oidc.logout(second.refreshToken as string);

      await expect(keycloak.oidc.refreshToken(second.refreshToken as string)).rejects.toBeInstanceOf(
        KeycloakInvalidCredentialsError,
      );
      expect((await keycloak.oidc.introspectToken(second.accessToken)).active).toBe(false);
      await expect(keycloak.oidc.verifyToken(second.accessToken, { remote: true })).rejects.toBeInstanceOf(
        KeycloakInvalidTokenError,
      );
      await expect(keycloak.oidc.verifyToken(second.accessToken)).resolves.toBeInstanceOf(AuthenticatedUser);
    });

    it('revokes a refresh token', async () => {
      const tokens = await keycloak.oidc.getToken('alice', 'alice-pass');
      await keycloak.oidc.revokeToken(tokens.refreshToken as string, 'refresh_token');
      await expect(keycloak.oidc.refreshToken(tokens.refreshToken as string)).rejects.toBeInstanceOf(
        KeycloakInvalidCredentialsError,
      );
    });

    it('issues client credentials tokens', async () => {
      const tokens = await keycloak.oidc.getClientCredentialsToken();
      const user = await keycloak.oidc.verifyToken(tokens.accessToken);
      expect(user.username).toBe('service-account-archinest-app');
    });

    it('exchanges a token for another audience', async () => {
      const subject = await keycloak.oidc.getToken('alice', 'alice-pass');
      const exchanged = await keycloak.oidc.exchangeToken(subject.accessToken, { audience: 'archinest-exchange-target' });
      const claims = (await keycloak.oidc.verifyToken(exchanged.accessToken)).claims;
      expect([claims['aud']].flat()).toContain('archinest-exchange-target');
    });

    it('rejects a bad exchange as a client error', async () => {
      const subject = await keycloak.oidc.getToken('alice', 'alice-pass');
      await expect(keycloak.oidc.exchangeToken(subject.accessToken, { audience: 'no-such-client' })).rejects.toBeInstanceOf(
        KeycloakBadRequestError,
      );
    });
  });

  describe('users', () => {
    it('creates, reads, searches, counts and updates a user', async () => {
      userId = await keycloak.users.create({
        username,
        email: `${username}@example.com`,
        firstName: 'Bob',
        lastName: 'Builder',
        password: 'Initial-pass-1',
        attributes: { team: ['blue'] },
      });
      expect(userId).toMatch(/^[0-9a-f-]{36}$/);

      const user = await keycloak.users.get(userId);
      expect(user.username).toBe(username);
      expect(user.enabled).toBe(true);
      expect((await keycloak.users.getByUsername(username)).id).toBe(userId);
      expect((await keycloak.users.getByEmail(`${username}@example.com`)).id).toBe(userId);
      expect((await keycloak.users.search({ search: username })).map((found) => found.id)).toEqual([userId]);
      expect(await keycloak.users.count({ username, exact: true })).toBe(1);

      await keycloak.users.update(userId, { firstName: 'Robert', attributes: { team: ['red'] } });
      const updated = await keycloak.users.get(userId);
      expect(updated.firstName).toBe('Robert');
      expect(updated.lastName).toBe('Builder');
      expect(updated.attributes?.['team']).toEqual(['red']);
    });

    it('maps duplicates and missing users', async () => {
      await expect(keycloak.users.create({ username })).rejects.toBeInstanceOf(KeycloakResourceExistsError);
      await expect(keycloak.users.get('00000000-0000-0000-0000-000000000000')).rejects.toBeInstanceOf(
        KeycloakResourceNotFoundError,
      );
      await expect(keycloak.users.getByUsername('nobody-here')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    });

    it('sets and resets passwords and toggles enabled', async () => {
      await keycloak.users.setPassword(userId, 'Second-pass-2');
      await expect(keycloak.oidc.getToken(username, 'Second-pass-2')).resolves.toHaveProperty('accessToken');
      await expect(keycloak.oidc.getToken(username, 'Initial-pass-1')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);

      await keycloak.users.disable(userId);
      expect((await keycloak.users.get(userId)).enabled).toBe(false);
      await expect(keycloak.oidc.getToken(username, 'Second-pass-2')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);

      await keycloak.users.enable(userId);
      await expect(keycloak.oidc.getToken(username, 'Second-pass-2')).resolves.toHaveProperty('accessToken');

      await keycloak.users.resetPassword(userId, 'Temporary-pass-3');
      expect((await keycloak.users.listCredentials(userId)).some((credential) => credential.type === 'password')).toBe(true);
    });

    it('lists and ends sessions', async () => {
      await keycloak.users.setPassword(userId, 'Second-pass-2');
      const tokens = await keycloak.oidc.getToken(username, 'Second-pass-2');
      const sessions = await keycloak.sessions.listForUser(userId);
      expect(sessions.length).toBeGreaterThanOrEqual(1);
      expect((await keycloak.sessions.listForClient('archinest-app')).some((session) => session.userId === userId)).toBe(true);

      const sessionId = (await keycloak.oidc.verifyToken(tokens.accessToken)).sessionId as string;
      expect(sessions.map((session) => session.id)).toContain(sessionId);
      await keycloak.sessions.delete(sessionId);
      expect((await keycloak.oidc.introspectToken(tokens.accessToken)).active).toBe(false);

      await keycloak.oidc.getToken(username, 'Second-pass-2');
      await keycloak.sessions.logoutUser(userId);
      expect(await keycloak.sessions.listForUser(userId)).toEqual([]);
    });

    it('manages required actions and reports action emails without SMTP as a server-side failure', async () => {
      await keycloak.requiredActions.setForUser(userId, ['UPDATE_PROFILE']);
      await keycloak.requiredActions.addForUser(userId, ['VERIFY_EMAIL', 'UPDATE_PROFILE']);
      expect((await keycloak.users.get(userId)).requiredActions?.sort()).toEqual(['UPDATE_PROFILE', 'VERIFY_EMAIL']);

      const providers = await keycloak.requiredActions.listProviders();
      expect(providers.some((provider) => provider.alias === 'UPDATE_PASSWORD')).toBe(true);
      await keycloak.requiredActions.updateProvider('CONFIGURE_TOTP', { enabled: true, defaultAction: false });

      await expect(keycloak.requiredActions.sendPasswordResetEmail(userId)).rejects.toSatisfy(
        (error: unknown) => error instanceof Error && 'httpStatus' in error,
      );
      await expect(keycloak.requiredActions.sendVerifyEmail(userId)).rejects.toSatisfy(
        (error: unknown) => error instanceof Error && 'httpStatus' in error,
      );
      await keycloak.requiredActions.setForUser(userId, []);
    });

    it('reads and clears brute force state', async () => {
      await expect(keycloak.oidc.getToken(username, 'wrong')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
      expect((await keycloak.attackDetection.getStatus(userId)).numFailures).toBeGreaterThanOrEqual(1);
      await keycloak.attackDetection.clear(userId);
      expect((await keycloak.attackDetection.getStatus(userId)).numFailures).toBe(0);
    });
  });

  describe('roles and groups', () => {
    const roleName = `role-${suffix}`;
    const clientRole = `client-role-${suffix}`;

    it('creates and lists realm and client roles', async () => {
      await keycloak.roles.createRealm({ name: roleName, description: 'temporary' });
      await expect(keycloak.roles.createRealm({ name: roleName }, false)).rejects.toBeInstanceOf(KeycloakResourceExistsError);
      expect((await keycloak.roles.getRealm(roleName)).description).toBe('temporary');
      expect((await keycloak.roles.listRealm(roleName)).map((role) => role.name)).toEqual([roleName]);

      await keycloak.roles.createClient('archinest-app', { name: clientRole });
      expect((await keycloak.roles.listClient('archinest-app')).map((role) => role.name)).toContain(clientRole);
    });

    it('assigns and unassigns realm and client roles', async () => {
      await keycloak.roleMappings.assignRealmRoles(userId, [roleName, 'user']);
      await keycloak.roleMappings.assignClientRoles(userId, 'archinest-app', [clientRole]);
      const mappings = await keycloak.roleMappings.getForUser(userId);
      expect(mappings.realmRoles).toEqual(expect.arrayContaining([roleName, 'user']));
      expect(mappings.clientRoles['archinest-app']).toEqual([clientRole]);

      await keycloak.users.setPassword(userId, 'Second-pass-2');
      const tokens = await keycloak.oidc.getToken(username, 'Second-pass-2');
      const user = await keycloak.oidc.verifyToken(tokens.accessToken);
      expect(user.hasRole(roleName)).toBe(true);
      expect(user.hasClientRole('archinest-app', clientRole)).toBe(true);

      await keycloak.roleMappings.unassignRealmRoles(userId, [roleName]);
      await keycloak.roleMappings.unassignClientRoles(userId, 'archinest-app', [clientRole]);
      const after = await keycloak.roleMappings.getForUser(userId);
      expect(after.realmRoles).not.toContain(roleName);
      expect(after.clientRoles['archinest-app'] ?? []).toEqual([]);
    });

    it('maps unknown roles and clients to not found', async () => {
      await expect(keycloak.roleMappings.assignRealmRoles(userId, ['no-such-role'])).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
      await expect(keycloak.roles.listClient('no-such-client')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    });

    it('manages groups, membership and group roles', async () => {
      const groupId = await keycloak.groups.create(`group-${suffix}`);
      const childId = await keycloak.groups.create('child', groupId);
      await expect(keycloak.groups.create(`group-${suffix}`)).rejects.toBeInstanceOf(KeycloakResourceExistsError);

      await keycloak.groups.update(groupId, { attributes: { tier: ['gold'] } });
      const group = await keycloak.groups.get(groupId);
      expect(group.attributes?.['tier']).toEqual(['gold']);
      expect((await keycloak.groups.list({ search: `group-${suffix}` })).map((found) => found.id)).toContain(groupId);

      await keycloak.groups.addUser(userId, groupId);
      expect((await keycloak.groups.listMembers(groupId)).map((member) => member.id)).toEqual([userId]);
      expect((await keycloak.groups.listForUser(userId)).map((found) => found.id)).toEqual([groupId]);

      await keycloak.roleMappings.assignGroupRealmRoles(groupId, [roleName]);
      const tokens = await keycloak.oidc.getToken(username, 'Second-pass-2');
      expect((await keycloak.oidc.verifyToken(tokens.accessToken)).hasRole(roleName)).toBe(true);
      await keycloak.roleMappings.unassignGroupRealmRoles(groupId, [roleName]);

      await keycloak.groups.removeUser(userId, groupId);
      expect(await keycloak.groups.listMembers(groupId)).toEqual([]);
      await keycloak.groups.delete(childId);
      await keycloak.groups.delete(groupId);
      await expect(keycloak.groups.get(groupId)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    });

    it('deletes roles', async () => {
      await keycloak.roles.deleteClient('archinest-app', clientRole);
      await keycloak.roles.deleteRealm(roleName);
      await expect(keycloak.roles.getRealm(roleName)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    });
  });

  describe('clients and realm', () => {
    it('manages a client and its secret', async () => {
      const clientId = `client-${suffix}`;
      const id = await keycloak.clients.create({
        clientId,
        publicClient: false,
        serviceAccountsEnabled: true,
        secret: 'initial-secret',
      });
      await expect(keycloak.clients.create({ clientId }, false)).rejects.toBeInstanceOf(KeycloakResourceExistsError);

      expect((await keycloak.clients.getByClientId(clientId)).id).toBe(id);
      expect((await keycloak.clients.list({ clientId })).map((client) => client.id)).toEqual([id]);
      expect(await keycloak.clients.getSecret(id)).toBe('initial-secret');
      const regenerated = await keycloak.clients.regenerateSecret(id);
      expect(regenerated).not.toBe('initial-secret');
      expect(await keycloak.clients.getSecret(id)).toBe(regenerated);
      expect((await keycloak.clients.getServiceAccountUser(id)).username).toBe(`service-account-${clientId}`);

      await keycloak.clients.update(id, { description: 'updated' });
      expect((await keycloak.clients.get(id)).description).toBe('updated');

      await keycloak.clients.delete(id);
      await expect(keycloak.clients.get(id)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    });

    it('reads the realm and its keys', async () => {
      const realm = await keycloak.realms.get();
      expect(realm.realm).toBe('archinest');
      await keycloak.realms.update({ displayName: 'ArchiNest test realm' });
      expect((await keycloak.realms.get()).displayName).toBe('ArchiNest test realm');
      expect((await keycloak.realms.listKeys()).some((key) => key.algorithm === 'RS256')).toBe(true);
    });
  });

  describe('admin credentials', () => {
    it('works with the master admin user and password grant', async () => {
      const config = baseConfig(serverUrl as string);
      config.ADMIN.REALM_NAME = 'master';
      config.ADMIN.CLIENT_ID = 'admin-cli';
      config.ADMIN.CLIENT_SECRET_KEY = '';
      config.ADMIN.USERNAME = 'admin';
      config.ADMIN.PASSWORD = 'admin';
      const viaMaster = new KeycloakAdapter(config);
      expect((await viaMaster.realms.get()).realm).toBe('archinest');
      viaMaster.onModuleDestroy();
    });

    it('reports rejected admin credentials as an internal failure', async () => {
      const config = baseConfig(serverUrl as string);
      config.ADMIN.CLIENT_SECRET_KEY = 'wrong';
      const broken = new KeycloakAdapter(config);
      await expect(broken.realms.get()).rejects.toMatchObject({ code: 'KEYCLOAK_ERROR', httpStatus: 500 });
      broken.onModuleDestroy();
    });
  });

  describe('cleanup', () => {
    it('deletes the user', async () => {
      await keycloak.users.delete(userId);
      await expect(keycloak.users.get(userId)).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    });
  });
});
