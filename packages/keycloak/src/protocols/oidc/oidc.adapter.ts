import { createHash } from 'node:crypto';
import {
  BaseError,
  KeycloakInsufficientPermissionsError,
  KeycloakInternalError,
  KeycloakInvalidTokenError,
  KeycloakUnavailableError,
} from '@archinest/core';
import type { KeycloakConfigSection } from '@archinest/core';
import type { JSONWebKeySet } from 'jose';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { asRecord } from '../../internal/payload.js';
import { AuthenticatedUser } from '../../nest/authenticated-user.js';
import { OidcPort } from './oidc.port.js';
import { grantedPermissions, requestRpt } from './uma-ticket-grant.js';
import type {
  ClientCredentialsOptions,
  KeycloakUserInfo,
  PasswordGrantOptions,
  PermissionPair,
  RptPermission,
  TokenExchangeOptions,
  TokenIntrospection,
  TokenSet,
  TokenType,
  VerifyTokenOptions,
} from './oidc.types.js';
import { JwksProvider, TokenVerifier } from './token-verifier.js';

const TOKEN_EXCHANGE_GRANT = 'urn:ietf:params:oauth:grant-type:token-exchange';
const DEFAULT_GRANT_SCOPE = 'openid';
const ACCESS_TOKEN_TYPE = 'urn:ietf:params:oauth:token-type:access_token';
const JWT_BEARER_GRANT = 'urn:ietf:params:oauth:grant-type:jwt-bearer';

interface IntrospectionCacheEntry {
  result: TokenIntrospection;
  expiresAt: number;
}

function toIntrospection(data: unknown): TokenIntrospection {
  const body = asRecord(data);
  const result: TokenIntrospection = { active: body['active'] === true, claims: body };
  if (typeof body['sub'] === 'string') result.sub = body['sub'];
  if (typeof body['username'] === 'string') result.username = body['username'];
  if (typeof body['client_id'] === 'string') result.clientId = body['client_id'];
  if (typeof body['scope'] === 'string') result.scope = body['scope'];
  if (typeof body['exp'] === 'number') result.exp = body['exp'];
  if (typeof body['iat'] === 'number') result.iat = body['iat'];
  return result;
}

export class OidcAdapter extends OidcPort {
  private readonly jwks: JwksProvider;
  private readonly verifier: TokenVerifier;
  private readonly introspections = new Map<string, IntrospectionCacheEntry>();

  constructor(
    private readonly connection: KeycloakConnection,
    private readonly config: KeycloakConfigSection,
  ) {
    super();
    this.jwks = new JwksProvider(
      () => this.fetchSigningKeys(),
      config.JWKS_CACHE_TTL_SECONDS,
      config.JWKS_MIN_REFETCH_SECONDS,
    );
    const { VERIFY_ISSUER, EXPECTED_AUDIENCE, LEEWAY_SECONDS } = config.TOKEN_VALIDATION;
    this.verifier = new TokenVerifier(this.jwks, {
      issuer: VERIFY_ISSUER ? config.issuer : undefined,
      audience: EXPECTED_AUDIENCE === '' ? undefined : EXPECTED_AUDIENCE,
      leewaySeconds: LEEWAY_SECONDS,
    });
  }

  clearCaches(): void {
    this.introspections.clear();
    this.jwks.invalidate();
  }

  getToken(username: string, password: string, options: PasswordGrantOptions = {}): Promise<TokenSet> {
    return this.connection.tokenRequest({
      grant_type: 'password',
      username,
      password,
      scope: options.scope ?? DEFAULT_GRANT_SCOPE,
      totp: options.totp,
    });
  }

  getClientCredentialsToken(options: ClientCredentialsOptions = {}): Promise<TokenSet> {
    return this.connection.tokenRequest({ grant_type: 'client_credentials', scope: options.scope ?? DEFAULT_GRANT_SCOPE });
  }

  getTokenFromCode(code: string, redirectUri: string, codeVerifier?: string): Promise<TokenSet> {
    return this.connection.tokenRequest({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
      scope: DEFAULT_GRANT_SCOPE,
    });
  }

  refreshToken(refreshToken: string): Promise<TokenSet> {
    return this.connection.tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken });
  }

  exchangeToken(subjectToken: string, options: TokenExchangeOptions = {}): Promise<TokenSet> {
    return this.connection.tokenRequest({
      grant_type: TOKEN_EXCHANGE_GRANT,
      subject_token: subjectToken,
      subject_token_type: options.subjectTokenType ?? ACCESS_TOKEN_TYPE,
      requested_token_type: options.requestedTokenType,
      audience: options.audience,
      scope: options.scope,
      requested_subject: options.requestedSubject,
      subject_issuer: options.subjectIssuer,
    });
  }

  async logout(refreshToken: string): Promise<void> {
    await this.connection.openIdForm('logout', { refresh_token: refreshToken });
  }

  async revokeToken(token: string, tokenType: TokenType = 'access_token'): Promise<void> {
    await this.connection.openIdForm('revoke', { token, token_type_hint: tokenType });
  }

  async introspectToken(token: string): Promise<TokenIntrospection> {
    const response = await this.connection.openIdForm('token/introspect', { token });
    return toIntrospection(response.data);
  }

  async getUserInfo(accessToken: string): Promise<KeycloakUserInfo> {
    const response = await this.connection.request({
      method: 'GET',
      path: `${this.connection.openIdPath}/userinfo`,
      kind: 'userinfo',
      bearer: accessToken,
    });
    const body = asRecord(response.data);
    if (typeof body['sub'] !== 'string') throw new KeycloakInvalidTokenError({ reason: 'userinfo carried no sub' });
    return body as KeycloakUserInfo;
  }

  async verifyToken(accessToken: string, options: VerifyTokenOptions = {}): Promise<AuthenticatedUser> {
    const claims = await this.verifier.verify(accessToken, options.audience);
    if (options.remote === true) await this.assertActive(accessToken);
    try {
      return AuthenticatedUser.fromClaims(claims);
    } catch (error) {
      throw new KeycloakInvalidTokenError({ reason: 'token carries no sub' }, { cause: error });
    }
  }

  async getJwks(): Promise<JSONWebKeySet> {
    const response = await this.connection.request({
      method: 'GET',
      path: `${this.connection.openIdPath}/certs`,
      kind: 'other',
    });
    const body = asRecord(response.data);
    if (!Array.isArray(body['keys'])) throw new KeycloakInternalError({ reason: 'JWKS response carried no keys' });
    return body as unknown as JSONWebKeySet;
  }

  async getWellKnownConfiguration(): Promise<Record<string, unknown>> {
    const response = await this.connection.request({
      method: 'GET',
      path: `${this.connection.realmPath}/.well-known/openid-configuration`,
      kind: 'other',
    });
    return asRecord(response.data);
  }

  getTokenInfo(accessToken: string): Promise<Record<string, unknown>> {
    return this.verifier.verify(accessToken);
  }

  async getPublicKey(): Promise<string> {
    const response = await this.connection.request({ method: 'GET', path: this.connection.realmPath, kind: 'other' });
    const key = asRecord(response.data)['public_key'];
    if (typeof key !== 'string') throw new KeycloakInternalError({ reason: 'realm response carried no public_key' });
    return `-----BEGIN PUBLIC KEY-----\n${key}\n-----END PUBLIC KEY-----`;
  }

  jwtBearerGrant(assertion: string, scope = 'openid'): Promise<TokenSet> {
    return this.connection.tokenRequest({ grant_type: JWT_BEARER_GRANT, scope, assertion });
  }

  requestRpt(accessToken: string, audience: string, permissions: string[] = []): Promise<TokenSet> {
    return requestRpt(this.connection, accessToken, audience, permissions);
  }

  async checkPermissions(accessToken: string, resource: string, scope: string): Promise<boolean> {
    try {
      return (await this.checkPermissionsBatch(accessToken, [[resource, scope]])).length > 0;
    } catch (error) {
      if (error instanceof BaseError) return false;
      throw error;
    }
  }

  async checkPermissionsBatch(accessToken: string, permissions: readonly PermissionPair[]): Promise<PermissionPair[]> {
    if (permissions.length === 0) return [];
    const asked = permissions.map(([resource, scope]) => `${resource}#${scope}`);
    let granted: RptPermission[];
    try {
      granted = await grantedPermissions(this.connection, accessToken, this.config.CLIENT_ID, asked);
    } catch (error) {
      if (error instanceof KeycloakInsufficientPermissionsError) return [];
      throw error;
    }
    return permissions.filter(([resource, scope]) =>
      granted.some((entry) => entry.rsname === resource && entry.scopes?.includes(scope)),
    );
  }

  private async assertActive(accessToken: string): Promise<void> {
    const key = createHash('sha256').update(accessToken).digest('hex');
    const now = Date.now();
    const cached = this.introspections.get(key);
    let result: TokenIntrospection;
    if (cached !== undefined && cached.expiresAt > now) {
      result = cached.result;
    } else {
      result = await this.introspectToken(accessToken);
      const ttl = this.config.REMOTE_CACHE_TTL_SECONDS * 1000;
      if (ttl > 0 && result.active) {
        if (this.introspections.size > 10_000) this.introspections.clear();
        this.introspections.set(key, { result, expiresAt: now + ttl });
      }
    }
    if (!result.active) throw new KeycloakInvalidTokenError({ reason: 'token is not active' });
  }

  private async fetchSigningKeys(): Promise<JSONWebKeySet> {
    try {
      return await this.getJwks();
    } catch (error) {
      if (error instanceof KeycloakUnavailableError) throw error;
      throw new KeycloakUnavailableError({ reason: 'signing keys could not be fetched' }, { cause: error });
    }
  }
}
