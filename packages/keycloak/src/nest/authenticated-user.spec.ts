import { describe, expect, it } from 'vitest';
import { AuthenticatedUser } from './authenticated-user.js';

const claims = {
  sub: 'user-1',
  preferred_username: 'alice',
  email: 'alice@example.com',
  email_verified: true,
  name: 'Alice Liddell',
  given_name: 'Alice',
  family_name: 'Liddell',
  azp: 'orders-api',
  sid: 'session-1',
  exp: 1_900_000_000,
  scope: 'openid  profile email',
  realm_access: { roles: ['user', 'admin'] },
  resource_access: { 'orders-api': { roles: ['orders:read'] }, account: { roles: ['view-profile'] } },
};

describe('AuthenticatedUser', () => {
  it('maps standard Keycloak claims', () => {
    const user = AuthenticatedUser.fromClaims(claims);

    expect(user.sub).toBe('user-1');
    expect(user.actorId).toBe('user-1');
    expect(user.username).toBe('alice');
    expect(user.email).toBe('alice@example.com');
    expect(user.emailVerified).toBe(true);
    expect(user.name).toBe('Alice Liddell');
    expect(user.givenName).toBe('Alice');
    expect(user.familyName).toBe('Liddell');
    expect(user.sessionId).toBe('session-1');
    expect(user.authorizedParty).toBe('orders-api');
    expect(user.expiresAt).toBe(1_900_000_000);
    expect(user.realmRoles).toEqual(['user', 'admin']);
    expect(user.clientRoles).toEqual({ 'orders-api': ['orders:read'], account: ['view-profile'] });
    expect(user.scopes).toEqual(['openid', 'profile', 'email']);
    expect(user.claims).toBe(claims);
  });

  it('tolerates missing optional claims', () => {
    const user = AuthenticatedUser.fromClaims({ sub: 'x' });

    expect(user.username).toBeUndefined();
    expect(user.email).toBeUndefined();
    expect(user.emailVerified).toBe(false);
    expect(user.realmRoles).toEqual([]);
    expect(user.clientRoles).toEqual({});
    expect(user.scopes).toEqual([]);
    expect(user.expiresAt).toBeUndefined();
  });

  it('ignores malformed role containers', () => {
    const user = AuthenticatedUser.fromClaims({
      sub: 'x',
      realm_access: 'nope',
      resource_access: { a: 'nope', b: { roles: [1, 'ok'] } },
    });

    expect(user.realmRoles).toEqual([]);
    expect(user.clientRoles).toEqual({ a: [], b: ['ok'] });
  });

  it('requires a subject', () => {
    expect(() => AuthenticatedUser.fromClaims({ preferred_username: 'x' })).toThrow(TypeError);
    expect(() => AuthenticatedUser.fromClaims({ sub: '' })).toThrow(TypeError);
  });

  it('answers role and scope questions', () => {
    const user = AuthenticatedUser.fromClaims(claims);

    expect(user.hasRealmRole('admin')).toBe(true);
    expect(user.hasRealmRole('orders:read')).toBe(false);
    expect(user.hasClientRole('orders-api', 'orders:read')).toBe(true);
    expect(user.hasClientRole('missing', 'orders:read')).toBe(false);
    expect(user.hasRole('orders:read')).toBe(false);
    expect(user.hasRole('orders:read', 'orders-api')).toBe(true);
    expect(user.hasAnyRole(['nope', 'admin'])).toBe(true);
    expect(user.hasAnyRole(['nope'])).toBe(false);
    expect(user.hasAllRoles(['admin', 'orders:read'], 'orders-api')).toBe(true);
    expect(user.hasAllRoles(['admin', 'orders:read'])).toBe(false);
    expect(user.hasScope('email')).toBe(true);
    expect(user.hasAllScopes(['email', 'profile'])).toBe(true);
    expect(user.hasAllScopes(['email', 'phone'])).toBe(false);
  });
});
