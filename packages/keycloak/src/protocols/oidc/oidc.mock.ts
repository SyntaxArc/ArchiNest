import { createPublicKey, randomUUID } from 'node:crypto';
import {
  KeycloakInvalidCredentialsError,
  KeycloakInvalidTokenError,
  KeycloakResourceNotFoundError,
} from '@archinest/core';
import type { JSONWebKeySet } from 'jose';
import type { MockStore, MockUser } from '../../mocks/mock-store.js';
import { grantsFor, isAsked } from '../../mocks/stores/authz-evaluate.js';
import type { MockTokens } from '../../mocks/mock-tokens.js';
import { AuthenticatedUser } from '../../nest/authenticated-user.js';
import { assertionGrant, mockRpt } from './oidc-grants.mock.js';
import { OidcPort } from './oidc.port.js';
import { organizationClaim } from './userinfo-organizations.mock.js';
import type {
  ClientCredentialsOptions,
  KeycloakUserInfo,
  PasswordGrantOptions,
  PermissionPair,
  TokenExchangeOptions,
  TokenIntrospection,
  TokenSet,
  TokenType,
  VerifyTokenOptions,
} from './oidc.types.js';

export class OidcMock extends OidcPort {
  constructor(
    private readonly store: MockStore,
    private readonly tokens: MockTokens,
  ) {
    super();
  }

  getJwks(): Promise<JSONWebKeySet> {
    return this.tokens.getJwks();
  }

  async getWellKnownConfiguration(): Promise<Record<string, unknown>> {
    const { issuer } = this.store;
    return {
      issuer,
      jwks_uri: `${issuer}/protocol/openid-connect/certs`,
      token_endpoint: `${issuer}/protocol/openid-connect/token`,
    };
  }

  async getToken(username: string, password: string, options: PasswordGrantOptions = {}): Promise<TokenSet> {
    const user = [...this.store.users.values()].find((candidate) => candidate.representation.username === username);
    if (user === undefined || user.password !== password || user.representation.enabled === false) {
      if (user !== undefined) user.failures += 1;
      throw new KeycloakInvalidCredentialsError({ status: 401 });
    }
    user.failures = 0;
    return this.tokenSetFor(user, this.openSession(user), options.scope);
  }

  async getClientCredentialsToken(options: ClientCredentialsOptions = {}): Promise<TokenSet> {
    const { clientId, lifespan } = this.store;
    return {
      accessToken: await this.tokens.issueToken({
        sub: `service-account-${clientId}`,
        username: `service-account-${clientId}`,
        scopes: options.scope === undefined ? ['openid'] : options.scope.split(' '),
      }),
      tokenType: 'Bearer',
      expiresIn: lifespan,
    };
  }

  async getTokenFromCode(code: string, _redirectUri?: string, _codeVerifier?: string): Promise<TokenSet> {
    const user = this.store.users.get(code);
    if (user === undefined) throw new KeycloakInvalidCredentialsError({ status: 400 });
    return this.tokenSetFor(user, this.openSession(user));
  }

  async refreshToken(refreshToken: string): Promise<TokenSet> {
    const sessionId = this.store.refreshTokens.get(refreshToken);
    const session = sessionId === undefined ? undefined : this.store.sessions.get(sessionId);
    if (sessionId === undefined || session === undefined) throw new KeycloakInvalidCredentialsError({ status: 400 });
    this.store.refreshTokens.delete(refreshToken);
    session.lastAccess = Date.now();
    return this.tokenSetFor(this.store.requireUser(session.userId), sessionId);
  }

  async exchangeToken(subjectToken: string, options: TokenExchangeOptions = {}): Promise<TokenSet> {
    const subject = await this.tokens.verifier.verify(subjectToken);
    let user: MockUser | undefined;
    if (options.requestedSubject !== undefined) {
      user =
        this.store.users.get(options.requestedSubject) ??
        [...this.store.users.values()].find((candidate) => candidate.representation.username === options.requestedSubject);
      if (user === undefined) throw new KeycloakResourceNotFoundError({ requestedSubject: options.requestedSubject });
    }
    const accessToken =
      user === undefined
        ? await this.tokens.issueToken({
            sub: String(subject.sub),
            ...(typeof subject['preferred_username'] === 'string' ? { username: subject['preferred_username'] } : {}),
            ...(options.audience === undefined ? {} : { audience: options.audience }),
            scopes:
              options.scope === undefined
                ? (typeof subject['scope'] === 'string' ? subject['scope'] : 'openid').split(' ')
                : options.scope.split(' '),
          })
        : await this.issueForUser(user, this.openSession(user), options.scope, this.store.clientId);
    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: this.store.lifespan,
      issuedTokenType: options.requestedTokenType ?? 'urn:ietf:params:oauth:token-type:access_token',
    };
  }

  async logout(refreshToken: string): Promise<void> {
    const sessionId = this.store.refreshTokens.get(refreshToken);
    if (sessionId === undefined) throw new KeycloakInvalidCredentialsError({ status: 400 });
    this.store.endSession(sessionId);
    this.store.refreshTokens.delete(refreshToken);
  }

  async revokeToken(token: string, tokenType: TokenType = 'access_token'): Promise<void> {
    if (tokenType === 'refresh_token') {
      this.store.refreshTokens.delete(token);
      return;
    }
    this.store.revokedTokens.add(token);
  }

  private isEnded(token: string, sessionId: unknown): boolean {
    return this.store.revokedTokens.has(token) || (typeof sessionId === 'string' && this.store.endedSessions.has(sessionId));
  }

  async introspectToken(token: string): Promise<TokenIntrospection> {
    try {
      const claims = await this.tokens.verifier.verify(token);
      if (this.isEnded(token, claims['sid'])) return { active: false, claims: { active: false } };
      return {
        active: true,
        claims: { ...claims, active: true },
        ...(claims.sub === undefined ? {} : { sub: claims.sub }),
        ...(typeof claims['preferred_username'] === 'string' ? { username: claims['preferred_username'] } : {}),
        ...(claims.exp === undefined ? {} : { exp: claims.exp }),
      };
    } catch {
      return { active: false, claims: { active: false } };
    }
  }

  async getUserInfo(accessToken: string): Promise<KeycloakUserInfo> {
    const claims = await this.tokens.verifier.verify(accessToken).catch((error: unknown) => {
      throw new KeycloakInvalidTokenError(undefined, { cause: error });
    });
    if (this.isEnded(accessToken, claims['sid'])) throw new KeycloakInvalidTokenError({ reason: 'token is not active' });
    const user = this.store.users.get(String(claims.sub));
    return {
      sub: String(claims.sub),
      ...(user?.representation.username === undefined ? {} : { preferred_username: user.representation.username }),
      ...(user?.representation.email === undefined ? {} : { email: user.representation.email }),
      ...organizationClaim(this.store, String(claims.sub), claims['scope']),
    };
  }

  async verifyToken(accessToken: string, options: VerifyTokenOptions = {}): Promise<AuthenticatedUser> {
    const claims = await this.tokens.verifier.verify(accessToken, options.audience);
    if (options.remote === true && !(await this.introspectToken(accessToken)).active) {
      throw new KeycloakInvalidTokenError({ reason: 'token is not active' });
    }
    try {
      return AuthenticatedUser.fromClaims(claims);
    } catch (error) {
      throw new KeycloakInvalidTokenError({ reason: 'token carries no sub' }, { cause: error });
    }
  }

  async getTokenInfo(accessToken: string): Promise<Record<string, unknown>> {
    return this.tokens.verifier.verify(accessToken);
  }

  async getPublicKey(): Promise<string> {
    const [key] = (await this.tokens.getJwks()).keys;
    return createPublicKey({ key: { ...key }, format: 'jwk' }).export({ type: 'spki', format: 'pem' }).toString();
  }

  async jwtBearerGrant(assertion: string, scope?: string): Promise<TokenSet> {
    return assertionGrant(this.store, this.tokens, assertion, scope);
  }

  requestRpt(accessToken: string, audience: string, permissions: string[] = []): Promise<TokenSet> {
    return mockRpt(this.store, this.tokens, accessToken, audience, permissions);
  }

  async checkPermissions(accessToken: string, resource: string, scope: string): Promise<boolean> {
    return (await this.checkPermissionsBatch(accessToken, [[resource, scope]])).length > 0;
  }

  async checkPermissionsBatch(accessToken: string, permissions: readonly PermissionPair[]): Promise<PermissionPair[]> {
    const claims = await this.tokens.verifier.verify(accessToken).catch(() => undefined);
    if (claims === undefined) return [];
    const granted = grantsFor(this.store, this.store.clientId, String(claims.sub));
    return permissions.filter(([resource, scope]) => isAsked(granted, { resource, scope }));
  }

  private issueForUser(user: MockUser, sessionId: string, scope: string | undefined, clientId: string): Promise<string> {
    const representation = user.representation;
    const clientRoles = Object.fromEntries([...user.clientRoles].map(([client, roles]) => [client, [...roles]]));
    return this.tokens.issueToken({
      sub: representation.id,
      username: representation.username,
      ...(representation.email === undefined
        ? {}
        : { email: representation.email, emailVerified: representation.emailVerified ?? false }),
      ...(representation.firstName === undefined ? {} : { givenName: representation.firstName }),
      ...(representation.lastName === undefined ? {} : { familyName: representation.lastName }),
      realmRoles: this.store.effectiveRealmRoles(user),
      clientRoles,
      scopes: scope === undefined ? ['openid', 'profile', 'email'] : scope.split(' '),
      sessionId,
      clientId,
    });
  }

  private async tokenSetFor(user: MockUser, sessionId: string, scope?: string): Promise<TokenSet> {
    const refreshToken = randomUUID();
    this.store.refreshTokens.set(refreshToken, sessionId);
    return {
      accessToken: await this.issueForUser(user, sessionId, scope, this.store.clientId),
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: this.store.lifespan,
      refreshExpiresIn: 1800,
      sessionState: sessionId,
      ...(scope === undefined ? {} : { scope }),
    };
  }

  private openSession(user: MockUser): string {
    const id = randomUUID();
    const now = Date.now();
    this.store.sessions.set(id, {
      id,
      userId: user.representation.id,
      username: user.representation.username,
      clientId: this.store.clientId,
      start: now,
      lastAccess: now,
    });
    const realm = this.store.realmState.find(this.store.realm);
    if (realm?.eventsConfig.eventsEnabled === true) {
      realm.events.push({ time: now, type: 'LOGIN', clientId: this.store.clientId, userId: user.representation.id });
    }
    return id;
  }
}
