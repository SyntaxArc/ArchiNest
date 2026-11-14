import { createHash } from 'node:crypto';
import { BaseError } from '@archinest/core';
import type { OnModuleDestroy } from '@nestjs/common';
import type { JSONWebKeySet } from 'jose';
import { AuthenticatedUser } from './authenticated-user.js';
import { KeycloakHttp } from './keycloak.http.js';
import type { KeycloakRequest, KeycloakResponse } from './keycloak.http.js';
import {
  KeycloakHttpFailure,
  KeycloakInternalError,
  KeycloakInvalidCredentialsError,
  KeycloakInvalidTokenError,
  KeycloakNetworkFailure,
  KeycloakResourceNotFoundError,
  KeycloakUnavailableError,
  mapKeycloakFailure,
} from './keycloak.errors.js';
import { KeycloakPort } from './keycloak.port.js';
import type { KeycloakConfigSection } from './keycloak.section.js';
import type {
  BruteForceStatus,
  ClientCredentialsOptions,
  CreateClientInput,
  CreateUserInput,
  ExecuteActionsEmailOptions,
  GroupSearchQuery,
  KeycloakClient,
  KeycloakCredential,
  KeycloakGroup,
  KeycloakHealth,
  KeycloakRealm,
  KeycloakRole,
  KeycloakSession,
  KeycloakUser,
  KeycloakUserInfo,
  PasswordGrantOptions,
  RealmKey,
  RequiredActionProvider,
  SendVerifyEmailOptions,
  TokenExchangeOptions,
  TokenIntrospection,
  TokenSet,
  TokenType,
  UpdateUserInput,
  UserRoleMappings,
  UserSearchQuery,
  VerifyTokenOptions,
} from './keycloak.types.js';
import { JwksProvider, TokenVerifier } from './token-verifier.js';

const TOKEN_EXCHANGE_GRANT = 'urn:ietf:params:oauth:grant-type:token-exchange';
const ACCESS_TOKEN_TYPE = 'urn:ietf:params:oauth:token-type:access_token';
const ADMIN_TOKEN_SKEW_MS = 10_000;

interface AdminTokenState {
  token: string;
  expiresAt: number;
}

interface IntrospectionCacheEntry {
  result: TokenIntrospection;
  expiresAt: number;
}

function segment(value: string): string {
  return encodeURIComponent(value);
}

function asRecord(data: unknown): Record<string, unknown> {
  return typeof data === 'object' && data !== null && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
}

function secretValue(data: unknown): string {
  const value = asRecord(data)['value'];
  return typeof value === 'string' ? value : '';
}

function asArray<T>(data: unknown): T[] {
  return Array.isArray(data) ? (data as T[]) : [];
}

function toTokenSet(data: unknown): TokenSet {
  const body = asRecord(data);
  const accessToken = body['access_token'];
  if (typeof accessToken !== 'string') {
    throw new KeycloakInternalError({ reason: 'token response carried no access_token' });
  }
  const tokenSet: TokenSet = {
    accessToken,
    tokenType: typeof body['token_type'] === 'string' ? body['token_type'] : 'Bearer',
    expiresIn: typeof body['expires_in'] === 'number' ? body['expires_in'] : 0,
  };
  if (typeof body['refresh_token'] === 'string') tokenSet.refreshToken = body['refresh_token'];
  if (typeof body['id_token'] === 'string') tokenSet.idToken = body['id_token'];
  if (typeof body['refresh_expires_in'] === 'number') tokenSet.refreshExpiresIn = body['refresh_expires_in'];
  if (typeof body['scope'] === 'string') tokenSet.scope = body['scope'];
  if (typeof body['session_state'] === 'string') tokenSet.sessionState = body['session_state'];
  if (typeof body['issued_token_type'] === 'string') tokenSet.issuedTokenType = body['issued_token_type'];
  return tokenSet;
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

function userQuery(query: UserSearchQuery | undefined): Record<string, string | number | boolean | undefined> {
  return {
    search: query?.search,
    username: query?.username,
    email: query?.email,
    firstName: query?.firstName,
    lastName: query?.lastName,
    enabled: query?.enabled,
    exact: query?.exact,
    first: query?.first,
    max: query?.max,
  };
}

export class KeycloakAdapter extends KeycloakPort implements OnModuleDestroy {
  private readonly http: KeycloakHttp;
  private readonly jwks: JwksProvider;
  private readonly verifier: TokenVerifier;
  private readonly clientUuids = new Map<string, string>();
  private readonly introspections = new Map<string, IntrospectionCacheEntry>();
  private adminState: AdminTokenState | undefined;
  private adminInflight: Promise<string> | undefined;

  constructor(
    private readonly config: KeycloakConfigSection,
    http?: KeycloakHttp,
  ) {
    super();
    this.http = http ?? new KeycloakHttp(config);
    this.jwks = new JwksProvider(
      () => this.fetchSigningKeys(),
      config.JWKS_CACHE_TTL_SECONDS,
      config.JWKS_MIN_REFETCH_SECONDS,
    );
    this.verifier = new TokenVerifier(this.jwks, {
      issuer: config.VERIFY_ISSUER ? config.issuer : undefined,
      audience: config.EXPECTED_AUDIENCE === '' ? undefined : config.EXPECTED_AUDIENCE,
      leewaySeconds: config.TOKEN_LEEWAY_SECONDS,
    });
  }

  onModuleDestroy(): void {
    this.http.close();
  }

  private get realmPath(): string {
    return `/realms/${segment(this.config.REALM)}`;
  }

  private get openIdPath(): string {
    return `${this.realmPath}/protocol/openid-connect`;
  }

  private get adminPath(): string {
    return `/admin/realms/${segment(this.config.REALM)}`;
  }

  private async call<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof KeycloakHttpFailure || error instanceof KeycloakNetworkFailure) {
        throw mapKeycloakFailure(error);
      }
      throw error;
    }
  }

  private clientAuth(): Record<string, string | undefined> {
    return {
      client_id: this.config.CLIENT_ID,
      client_secret: this.config.CLIENT_SECRET === '' ? undefined : this.config.CLIENT_SECRET,
    };
  }

  private async tokenRequest(form: Record<string, string | undefined>): Promise<TokenSet> {
    const response = await this.call(() =>
      this.http.request({ method: 'POST', path: `${this.openIdPath}/token`, kind: 'token', form: { ...this.clientAuth(), ...form } }),
    );
    return toTokenSet(response.data);
  }

  getToken(username: string, password: string, options: PasswordGrantOptions = {}): Promise<TokenSet> {
    return this.tokenRequest({
      grant_type: 'password',
      username,
      password,
      scope: options.scope,
      totp: options.totp,
    });
  }

  getClientCredentialsToken(options: ClientCredentialsOptions = {}): Promise<TokenSet> {
    return this.tokenRequest({ grant_type: 'client_credentials', scope: options.scope });
  }

  getTokenFromCode(code: string, redirectUri: string, codeVerifier?: string): Promise<TokenSet> {
    return this.tokenRequest({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    });
  }

  refreshToken(refreshToken: string): Promise<TokenSet> {
    return this.tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken });
  }

  exchangeToken(subjectToken: string, options: TokenExchangeOptions = {}): Promise<TokenSet> {
    return this.tokenRequest({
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
    await this.call(() =>
      this.http.request({
        method: 'POST',
        path: `${this.openIdPath}/logout`,
        kind: 'token',
        form: { ...this.clientAuth(), refresh_token: refreshToken },
      }),
    );
  }

  async revokeToken(token: string, tokenType: TokenType = 'access_token'): Promise<void> {
    await this.call(() =>
      this.http.request({
        method: 'POST',
        path: `${this.openIdPath}/revoke`,
        kind: 'token',
        form: { ...this.clientAuth(), token, token_type_hint: tokenType },
      }),
    );
  }

  async introspectToken(token: string): Promise<TokenIntrospection> {
    const response = await this.call(() =>
      this.http.request({
        method: 'POST',
        path: `${this.openIdPath}/token/introspect`,
        kind: 'token',
        form: { ...this.clientAuth(), token },
      }),
    );
    return toIntrospection(response.data);
  }

  async getUserInfo(accessToken: string): Promise<KeycloakUserInfo> {
    const response = await this.call(() =>
      this.http.request({ method: 'GET', path: `${this.openIdPath}/userinfo`, kind: 'userinfo', bearer: accessToken }),
    );
    const body = asRecord(response.data);
    if (typeof body['sub'] !== 'string') throw new KeycloakInvalidTokenError({ reason: 'userinfo carried no sub' });
    return body as KeycloakUserInfo;
  }

  async verifyToken(accessToken: string, options: VerifyTokenOptions = {}): Promise<AuthenticatedUser> {
    const claims = await this.verifier.verify(accessToken, options.audience);
    const remote = options.remote ?? this.config.REMOTE_INTROSPECTION;
    if (remote) await this.assertActive(accessToken);
    try {
      return AuthenticatedUser.fromClaims(claims);
    } catch (error) {
      throw new KeycloakInvalidTokenError({ reason: 'token carries no sub' }, { cause: error });
    }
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

  async getJwks(): Promise<JSONWebKeySet> {
    const response = await this.call(() =>
      this.http.request({ method: 'GET', path: `${this.openIdPath}/certs`, kind: 'other' }),
    );
    const body = asRecord(response.data);
    if (!Array.isArray(body['keys'])) throw new KeycloakInternalError({ reason: 'JWKS response carried no keys' });
    return body as unknown as JSONWebKeySet;
  }

  async getWellKnownConfiguration(): Promise<Record<string, unknown>> {
    const response = await this.call(() =>
      this.http.request({ method: 'GET', path: `${this.realmPath}/.well-known/openid-configuration`, kind: 'other' }),
    );
    return asRecord(response.data);
  }

  async check(): Promise<KeycloakHealth> {
    const started = Date.now();
    try {
      const configuration = await this.getWellKnownConfiguration();
      const issuer = typeof configuration['issuer'] === 'string' ? configuration['issuer'] : undefined;
      return { status: 'up', latencyMs: Date.now() - started, ...(issuer === undefined ? {} : { issuer }) };
    } catch (error) {
      return {
        status: 'down',
        latencyMs: Date.now() - started,
        error: error instanceof BaseError ? `${error.code}: ${error.message}` : error instanceof Error ? error.message : String(error),
      };
    }
  }

  private adminCredentials(): { realm: string; form: Record<string, string> } {
    const { config } = this;
    if (config.ADMIN_USERNAME !== '') {
      return {
        realm: config.ADMIN_REALM,
        form: {
          grant_type: 'password',
          client_id: config.ADMIN_CLIENT_ID,
          ...(config.ADMIN_CLIENT_SECRET === '' ? {} : { client_secret: config.ADMIN_CLIENT_SECRET }),
          username: config.ADMIN_USERNAME,
          password: config.ADMIN_PASSWORD,
        },
      };
    }
    if (config.ADMIN_CLIENT_SECRET !== '') {
      return {
        realm: config.ADMIN_REALM,
        form: {
          grant_type: 'client_credentials',
          client_id: config.ADMIN_CLIENT_ID,
          client_secret: config.ADMIN_CLIENT_SECRET,
        },
      };
    }
    if (config.CLIENT_ID !== '' && config.CLIENT_SECRET !== '') {
      return {
        realm: config.REALM,
        form: { grant_type: 'client_credentials', client_id: config.CLIENT_ID, client_secret: config.CLIENT_SECRET },
      };
    }
    throw new KeycloakInternalError({ reason: 'admin credentials are not configured' });
  }

  private async adminToken(): Promise<string> {
    if (this.adminState !== undefined && this.adminState.expiresAt > Date.now()) return this.adminState.token;
    this.adminInflight ??= this.fetchAdminToken().finally(() => {
      this.adminInflight = undefined;
    });
    return this.adminInflight;
  }

  private async fetchAdminToken(): Promise<string> {
    const { realm, form } = this.adminCredentials();
    let tokenSet: TokenSet;
    try {
      const response = await this.call(() =>
        this.http.request({
          method: 'POST',
          path: `/realms/${segment(realm)}/protocol/openid-connect/token`,
          kind: 'token',
          form,
        }),
      );
      tokenSet = toTokenSet(response.data);
    } catch (error) {
      if (error instanceof KeycloakInvalidCredentialsError) {
        throw new KeycloakInternalError(
          { reason: 'admin credentials rejected' },
          { cause: error, message: 'Keycloak admin credentials rejected' },
        );
      }
      throw error;
    }
    this.adminState = {
      token: tokenSet.accessToken,
      expiresAt: Date.now() + Math.max(tokenSet.expiresIn * 1000 - ADMIN_TOKEN_SKEW_MS, 0),
    };
    return tokenSet.accessToken;
  }

  private async admin(
    method: KeycloakRequest['method'],
    path: string,
    extra: Pick<KeycloakRequest, 'query' | 'json' | 'creating'> = {},
  ): Promise<KeycloakResponse> {
    for (let attempt = 0; ; attempt += 1) {
      const bearer = await this.adminToken();
      try {
        return await this.call(() =>
          this.http.request({ method, path: `${this.adminPath}${path}`, kind: 'admin', bearer, ...extra }),
        );
      } catch (error) {
        const expired = error instanceof KeycloakInternalError && attempt === 0 && this.isAdminRejection(error);
        if (!expired) throw error;
        this.adminState = undefined;
      }
    }
  }

  private isAdminRejection(error: KeycloakInternalError): boolean {
    return error.details?.['reason'] === 'admin credentials rejected';
  }

  private createdId(response: KeycloakResponse): string {
    const location = response.headers['location'];
    const id = typeof location === 'string' ? location.split('/').filter((part) => part !== '').pop() : undefined;
    if (id === undefined) throw new KeycloakInternalError({ reason: 'create response carried no Location header' });
    return decodeURIComponent(id);
  }

  async createUser(input: CreateUserInput): Promise<string> {
    const { password, temporaryPassword, ...rest } = input;
    const representation: Record<string, unknown> = { enabled: true, ...rest };
    if (password !== undefined) {
      representation['credentials'] = [{ type: 'password', value: password, temporary: temporaryPassword ?? false }];
    }
    const response = await this.admin('POST', '/users', { json: representation, creating: true });
    return this.createdId(response);
  }

  async getUser(userId: string): Promise<KeycloakUser> {
    const response = await this.admin('GET', `/users/${segment(userId)}`);
    return response.data as KeycloakUser;
  }

  async getUserByUsername(username: string): Promise<KeycloakUser> {
    const users = await this.searchUsers({ username, exact: true, max: 1 });
    const user = users[0];
    if (user === undefined) throw new KeycloakResourceNotFoundError({ username });
    return user;
  }

  async getUserByEmail(email: string): Promise<KeycloakUser> {
    const users = await this.searchUsers({ email, exact: true, max: 1 });
    const user = users[0];
    if (user === undefined) throw new KeycloakResourceNotFoundError({ email });
    return user;
  }

  async searchUsers(query?: UserSearchQuery): Promise<KeycloakUser[]> {
    const response = await this.admin('GET', '/users', { query: { ...userQuery(query), briefRepresentation: false } });
    return asArray<KeycloakUser>(response.data);
  }

  async countUsers(query?: UserSearchQuery): Promise<number> {
    const response = await this.admin('GET', '/users/count', { query: userQuery(query) });
    return typeof response.data === 'number' ? response.data : 0;
  }

  async updateUser(userId: string, input: UpdateUserInput): Promise<void> {
    const current = await this.getUser(userId);
    await this.admin('PUT', `/users/${segment(userId)}`, { json: { ...current, ...input } });
  }

  async deleteUser(userId: string): Promise<void> {
    await this.admin('DELETE', `/users/${segment(userId)}`);
  }

  setUserEnabled(userId: string, enabled: boolean): Promise<void> {
    return this.updateUser(userId, { enabled });
  }

  async setPassword(userId: string, password: string, temporary = false): Promise<void> {
    await this.admin('PUT', `/users/${segment(userId)}/reset-password`, {
      json: { type: 'password', value: password, temporary },
    });
  }

  async getUserCredentials(userId: string): Promise<KeycloakCredential[]> {
    const response = await this.admin('GET', `/users/${segment(userId)}/credentials`);
    return asArray<KeycloakCredential>(response.data);
  }

  async deleteUserCredential(userId: string, credentialId: string): Promise<void> {
    await this.admin('DELETE', `/users/${segment(userId)}/credentials/${segment(credentialId)}`);
  }

  async getUserSessions(userId: string): Promise<KeycloakSession[]> {
    const response = await this.admin('GET', `/users/${segment(userId)}/sessions`);
    return asArray<KeycloakSession>(response.data);
  }

  async logoutUser(userId: string): Promise<void> {
    await this.admin('POST', `/users/${segment(userId)}/logout`);
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.admin('DELETE', `/sessions/${segment(sessionId)}`);
  }

  async getClientSessions(clientId: string, first?: number, max?: number): Promise<KeycloakSession[]> {
    const uuid = await this.resolveClientUuid(clientId);
    const response = await this.admin('GET', `/clients/${segment(uuid)}/user-sessions`, { query: { first, max } });
    return asArray<KeycloakSession>(response.data);
  }

  private async resolveClientUuid(clientId: string): Promise<string> {
    const known = this.clientUuids.get(clientId);
    if (known !== undefined) return known;
    const response = await this.admin('GET', '/clients', { query: { clientId } });
    const match = asArray<KeycloakClient>(response.data).find((client) => client.clientId === clientId);
    if (match === undefined) throw new KeycloakResourceNotFoundError({ clientId });
    this.clientUuids.set(clientId, match.id);
    return match.id;
  }

  async listRealmRoles(search?: string): Promise<KeycloakRole[]> {
    const response = await this.admin('GET', '/roles', { query: { search } });
    return asArray<KeycloakRole>(response.data);
  }

  async getRealmRole(name: string): Promise<KeycloakRole> {
    const response = await this.admin('GET', `/roles/${segment(name)}`);
    return response.data as KeycloakRole;
  }

  async createRealmRole(role: KeycloakRole): Promise<void> {
    await this.admin('POST', '/roles', { json: role, creating: true });
  }

  async deleteRealmRole(name: string): Promise<void> {
    await this.admin('DELETE', `/roles/${segment(name)}`);
  }

  async listClientRoles(clientId: string): Promise<KeycloakRole[]> {
    const uuid = await this.resolveClientUuid(clientId);
    const response = await this.admin('GET', `/clients/${segment(uuid)}/roles`);
    return asArray<KeycloakRole>(response.data);
  }

  async createClientRole(clientId: string, role: KeycloakRole): Promise<void> {
    const uuid = await this.resolveClientUuid(clientId);
    await this.admin('POST', `/clients/${segment(uuid)}/roles`, { json: role, creating: true });
  }

  async deleteClientRole(clientId: string, name: string): Promise<void> {
    const uuid = await this.resolveClientUuid(clientId);
    await this.admin('DELETE', `/clients/${segment(uuid)}/roles/${segment(name)}`);
  }

  async getUserRoles(userId: string): Promise<UserRoleMappings> {
    const response = await this.admin('GET', `/users/${segment(userId)}/role-mappings`);
    const body = asRecord(response.data);
    const realmRoles = asArray<KeycloakRole>(body['realmMappings']).map((role) => role.name);
    const clientRoles: Record<string, string[]> = {};
    for (const [clientId, entry] of Object.entries(asRecord(body['clientMappings']))) {
      clientRoles[clientId] = asArray<KeycloakRole>(asRecord(entry)['mappings']).map((role) => role.name);
    }
    return { realmRoles, clientRoles };
  }

  private realmRoleRepresentations(names: readonly string[]): Promise<KeycloakRole[]> {
    return Promise.all(names.map((name) => this.getRealmRole(name)));
  }

  private async clientRoleRepresentations(clientId: string, names: readonly string[]): Promise<KeycloakRole[]> {
    const uuid = await this.resolveClientUuid(clientId);
    return Promise.all(
      names.map(async (name) => {
        const response = await this.admin('GET', `/clients/${segment(uuid)}/roles/${segment(name)}`);
        return response.data as KeycloakRole;
      }),
    );
  }

  async assignRealmRoles(userId: string, roles: readonly string[]): Promise<void> {
    const json = await this.realmRoleRepresentations(roles);
    await this.admin('POST', `/users/${segment(userId)}/role-mappings/realm`, { json });
  }

  async unassignRealmRoles(userId: string, roles: readonly string[]): Promise<void> {
    const json = await this.realmRoleRepresentations(roles);
    await this.admin('DELETE', `/users/${segment(userId)}/role-mappings/realm`, { json });
  }

  async assignClientRoles(userId: string, clientId: string, roles: readonly string[]): Promise<void> {
    const uuid = await this.resolveClientUuid(clientId);
    const json = await this.clientRoleRepresentations(clientId, roles);
    await this.admin('POST', `/users/${segment(userId)}/role-mappings/clients/${segment(uuid)}`, { json });
  }

  async unassignClientRoles(userId: string, clientId: string, roles: readonly string[]): Promise<void> {
    const uuid = await this.resolveClientUuid(clientId);
    const json = await this.clientRoleRepresentations(clientId, roles);
    await this.admin('DELETE', `/users/${segment(userId)}/role-mappings/clients/${segment(uuid)}`, { json });
  }

  async listGroups(query?: GroupSearchQuery): Promise<KeycloakGroup[]> {
    const response = await this.admin('GET', '/groups', {
      query: { search: query?.search, first: query?.first, max: query?.max, exact: query?.exact },
    });
    return asArray<KeycloakGroup>(response.data);
  }

  async getGroup(groupId: string): Promise<KeycloakGroup> {
    const response = await this.admin('GET', `/groups/${segment(groupId)}`);
    return response.data as KeycloakGroup;
  }

  async createGroup(name: string, parentId?: string): Promise<string> {
    const path = parentId === undefined ? '/groups' : `/groups/${segment(parentId)}/children`;
    const response = await this.admin('POST', path, { json: { name }, creating: true });
    return this.createdId(response);
  }

  async updateGroup(groupId: string, input: { name?: string; attributes?: Record<string, string[]> }): Promise<void> {
    const current = await this.getGroup(groupId);
    await this.admin('PUT', `/groups/${segment(groupId)}`, { json: { ...current, ...input } });
  }

  async deleteGroup(groupId: string): Promise<void> {
    await this.admin('DELETE', `/groups/${segment(groupId)}`);
  }

  async getGroupMembers(groupId: string, first?: number, max?: number): Promise<KeycloakUser[]> {
    const response = await this.admin('GET', `/groups/${segment(groupId)}/members`, { query: { first, max } });
    return asArray<KeycloakUser>(response.data);
  }

  async addUserToGroup(userId: string, groupId: string): Promise<void> {
    await this.admin('PUT', `/users/${segment(userId)}/groups/${segment(groupId)}`);
  }

  async removeUserFromGroup(userId: string, groupId: string): Promise<void> {
    await this.admin('DELETE', `/users/${segment(userId)}/groups/${segment(groupId)}`);
  }

  async getUserGroups(userId: string): Promise<KeycloakGroup[]> {
    const response = await this.admin('GET', `/users/${segment(userId)}/groups`);
    return asArray<KeycloakGroup>(response.data);
  }

  async assignGroupRealmRoles(groupId: string, roles: readonly string[]): Promise<void> {
    const json = await this.realmRoleRepresentations(roles);
    await this.admin('POST', `/groups/${segment(groupId)}/role-mappings/realm`, { json });
  }

  async unassignGroupRealmRoles(groupId: string, roles: readonly string[]): Promise<void> {
    const json = await this.realmRoleRepresentations(roles);
    await this.admin('DELETE', `/groups/${segment(groupId)}/role-mappings/realm`, { json });
  }

  async setRequiredActions(userId: string, actions: readonly string[]): Promise<void> {
    await this.updateUser(userId, { requiredActions: [...actions] });
  }

  async addRequiredActions(userId: string, actions: readonly string[]): Promise<void> {
    const user = await this.getUser(userId);
    const merged = [...new Set([...(user.requiredActions ?? []), ...actions])];
    await this.setRequiredActions(userId, merged);
  }

  async listRequiredActionProviders(): Promise<RequiredActionProvider[]> {
    const response = await this.admin('GET', '/authentication/required-actions');
    return asArray<RequiredActionProvider>(response.data);
  }

  async updateRequiredActionProvider(
    alias: string,
    input: { enabled?: boolean; defaultAction?: boolean; priority?: number },
  ): Promise<void> {
    const current = await this.admin('GET', `/authentication/required-actions/${segment(alias)}`);
    await this.admin('PUT', `/authentication/required-actions/${segment(alias)}`, {
      json: { ...asRecord(current.data), ...input },
    });
  }

  async executeActionsEmail(
    userId: string,
    actions: readonly string[],
    options: ExecuteActionsEmailOptions = {},
  ): Promise<void> {
    await this.admin('PUT', `/users/${segment(userId)}/execute-actions-email`, {
      query: { client_id: options.clientId, redirect_uri: options.redirectUri, lifespan: options.lifespanSeconds },
      json: [...actions],
    });
  }

  async sendVerifyEmail(userId: string, options: SendVerifyEmailOptions = {}): Promise<void> {
    await this.admin('PUT', `/users/${segment(userId)}/send-verify-email`, {
      query: { client_id: options.clientId, redirect_uri: options.redirectUri },
    });
  }

  async listClients(query?: {
    clientId?: string;
    search?: boolean;
    first?: number;
    max?: number;
  }): Promise<KeycloakClient[]> {
    const response = await this.admin('GET', '/clients', {
      query: { clientId: query?.clientId, search: query?.search, first: query?.first, max: query?.max },
    });
    return asArray<KeycloakClient>(response.data);
  }

  async getClient(id: string): Promise<KeycloakClient> {
    const response = await this.admin('GET', `/clients/${segment(id)}`);
    return response.data as KeycloakClient;
  }

  async getClientByClientId(clientId: string): Promise<KeycloakClient> {
    const uuid = await this.resolveClientUuid(clientId);
    return this.getClient(uuid);
  }

  async createClient(input: CreateClientInput): Promise<string> {
    const response = await this.admin('POST', '/clients', { json: input, creating: true });
    return this.createdId(response);
  }

  async updateClient(id: string, input: Partial<CreateClientInput>): Promise<void> {
    const current = await this.getClient(id);
    await this.admin('PUT', `/clients/${segment(id)}`, { json: { ...current, ...input } });
    this.clientUuids.delete(current.clientId);
  }

  async deleteClient(id: string): Promise<void> {
    const current = await this.getClient(id);
    await this.admin('DELETE', `/clients/${segment(id)}`);
    this.clientUuids.delete(current.clientId);
  }

  async getClientSecret(id: string): Promise<string> {
    const response = await this.admin('GET', `/clients/${segment(id)}/client-secret`);
    return secretValue(response.data);
  }

  async regenerateClientSecret(id: string): Promise<string> {
    const response = await this.admin('POST', `/clients/${segment(id)}/client-secret`);
    return secretValue(response.data);
  }

  async getServiceAccountUser(id: string): Promise<KeycloakUser> {
    const response = await this.admin('GET', `/clients/${segment(id)}/service-account-user`);
    return response.data as KeycloakUser;
  }

  async getRealm(): Promise<KeycloakRealm> {
    const response = await this.admin('GET', '');
    return response.data as KeycloakRealm;
  }

  async updateRealm(input: Partial<KeycloakRealm>): Promise<void> {
    await this.admin('PUT', '', { json: input });
  }

  async getRealmKeys(): Promise<RealmKey[]> {
    const response = await this.admin('GET', '/keys');
    return asArray<RealmKey>(asRecord(response.data)['keys']);
  }

  async getBruteForceStatus(userId: string): Promise<BruteForceStatus> {
    const response = await this.admin('GET', `/attack-detection/brute-force/users/${segment(userId)}`);
    return response.data as BruteForceStatus;
  }

  async clearBruteForce(userId: string): Promise<void> {
    await this.admin('DELETE', `/attack-detection/brute-force/users/${segment(userId)}`);
  }
}
