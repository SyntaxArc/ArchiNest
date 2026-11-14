import { randomUUID } from 'node:crypto';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { JSONWebKeySet, JWK, JWTPayload } from 'jose';
import { AuthenticatedUser } from './authenticated-user.js';
import {
  KeycloakInsufficientPermissionsError,
  KeycloakInvalidCredentialsError,
  KeycloakInvalidTokenError,
  KeycloakResourceExistsError,
  KeycloakResourceNotFoundError,
} from './keycloak.errors.js';
import { KeycloakPort } from './keycloak.port.js';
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

export interface KeycloakMockOptions {
  realm?: string;
  issuer?: string;
  clientId?: string;
  clientSecret?: string;
  accessTokenLifespanSeconds?: number;
}

export interface IssueTokenOptions {
  sub?: string;
  username?: string;
  email?: string;
  emailVerified?: boolean;
  name?: string;
  givenName?: string;
  familyName?: string;
  realmRoles?: string[];
  clientRoles?: Record<string, string[]>;
  scopes?: string[];
  audience?: string | string[];
  clientId?: string;
  sessionId?: string;
  expiresInSeconds?: number;
  omitSubject?: boolean;
  issuer?: string;
  type?: string;
  claims?: Record<string, unknown>;
}

export interface SentEmail {
  userId: string;
  kind: 'execute-actions' | 'verify-email';
  actions: string[];
}

interface MockUser {
  representation: KeycloakUser;
  password: string | undefined;
  temporaryPassword: boolean;
  realmRoles: Set<string>;
  clientRoles: Map<string, Set<string>>;
  groups: Set<string>;
  failures: number;
}

interface MockGroup {
  id: string;
  name: string;
  path: string;
  parentId: string | undefined;
  attributes: Record<string, string[]>;
  realmRoles: Set<string>;
}

interface MockClient {
  representation: KeycloakClient;
  secret: string;
  roles: Map<string, KeycloakRole>;
}

interface MockSession {
  id: string;
  userId: string;
  username: string;
  clientId: string;
  start: number;
  lastAccess: number;
}

function matches(value: string | undefined, needle: string | undefined, exact: boolean): boolean {
  if (needle === undefined) return true;
  if (value === undefined) return false;
  return exact ? value.toLowerCase() === needle.toLowerCase() : value.toLowerCase().includes(needle.toLowerCase());
}

function page<T>(items: T[], first = 0, max = 100): T[] {
  return items.slice(first, first + max);
}

export class KeycloakMock extends KeycloakPort {
  readonly realm: string;
  readonly issuer: string;
  readonly clientId: string;
  readonly sentEmails: SentEmail[] = [];

  private readonly clientSecret: string;
  private readonly lifespan: number;
  private readonly keys = generateKeyPair('ES256').then(async ({ publicKey, privateKey }) => {
    const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'mock-key', alg: 'ES256', use: 'sig' };
    return { privateKey, jwk };
  });
  private readonly verifier: TokenVerifier;
  private readonly users = new Map<string, MockUser>();
  private readonly realmRoles = new Map<string, KeycloakRole>();
  private readonly clients = new Map<string, MockClient>();
  private readonly groups = new Map<string, MockGroup>();
  private readonly sessions = new Map<string, MockSession>();
  private readonly refreshTokens = new Map<string, string>();
  private readonly revokedTokens = new Set<string>();
  private readonly endedSessions = new Set<string>();
  private readonly requiredActionProviders = new Map<string, RequiredActionProvider>();
  private realmRepresentation: KeycloakRealm;
  private healthy = true;

  constructor(options: KeycloakMockOptions = {}) {
    super();
    this.realm = options.realm ?? 'test';
    this.issuer = options.issuer ?? `http://keycloak.mock/realms/${this.realm}`;
    this.clientId = options.clientId ?? 'test-client';
    this.clientSecret = options.clientSecret ?? 'test-secret';
    this.lifespan = options.accessTokenLifespanSeconds ?? 300;
    this.realmRepresentation = { realm: this.realm, enabled: true };
    this.verifier = new TokenVerifier(
      new JwksProvider(() => this.getJwks(), 3600, 0),
      { issuer: this.issuer, audience: undefined, leewaySeconds: 0 },
    );
    this.registerClient({ clientId: this.clientId, enabled: true, serviceAccountsEnabled: true }, this.clientSecret);
    for (const alias of ['VERIFY_EMAIL', 'UPDATE_PASSWORD', 'UPDATE_PROFILE', 'CONFIGURE_TOTP']) {
      this.requiredActionProviders.set(alias, { alias, name: alias, providerId: alias, enabled: true, defaultAction: false, priority: 0 });
    }
  }

  setHealthy(healthy: boolean): void {
    this.healthy = healthy;
  }

  reset(): void {
    this.users.clear();
    this.realmRoles.clear();
    this.groups.clear();
    this.sessions.clear();
    this.refreshTokens.clear();
    this.revokedTokens.clear();
    this.endedSessions.clear();
    this.sentEmails.length = 0;
  }

  async issueToken(options: IssueTokenOptions = {}): Promise<string> {
    const { privateKey } = await this.keys;
    const sub = options.sub ?? randomUUID();
    const claims: JWTPayload = {
      typ: options.type ?? 'Bearer',
      azp: options.clientId ?? this.clientId,
      sid: options.sessionId ?? randomUUID(),
      ...(options.username === undefined ? {} : { preferred_username: options.username }),
      ...(options.email === undefined ? {} : { email: options.email, email_verified: options.emailVerified ?? true }),
      ...(options.name === undefined ? {} : { name: options.name }),
      ...(options.givenName === undefined ? {} : { given_name: options.givenName }),
      ...(options.familyName === undefined ? {} : { family_name: options.familyName }),
      realm_access: { roles: options.realmRoles ?? [] },
      resource_access: Object.fromEntries(
        Object.entries(options.clientRoles ?? {}).map(([client, roles]) => [client, { roles }]),
      ),
      scope: (options.scopes ?? ['openid']).join(' '),
      ...options.claims,
    };
    const builder = new SignJWT(claims)
      .setProtectedHeader({ alg: 'ES256', kid: 'mock-key', typ: 'JWT' })
      .setIssuer(options.issuer ?? this.issuer)
      .setJti(randomUUID())
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + (options.expiresInSeconds ?? this.lifespan));
    if (options.omitSubject !== true) builder.setSubject(sub);
    if (options.audience !== undefined) builder.setAudience(options.audience);
    return builder.sign(privateKey);
  }

  async getJwks(): Promise<JSONWebKeySet> {
    const { jwk } = await this.keys;
    return { keys: [jwk] };
  }

  async getWellKnownConfiguration(): Promise<Record<string, unknown>> {
    return {
      issuer: this.issuer,
      jwks_uri: `${this.issuer}/protocol/openid-connect/certs`,
      token_endpoint: `${this.issuer}/protocol/openid-connect/token`,
    };
  }

  async check(): Promise<KeycloakHealth> {
    return this.healthy
      ? { status: 'up', latencyMs: 0, issuer: this.issuer }
      : { status: 'down', latencyMs: 0, error: 'mock marked unhealthy' };
  }

  private registerClient(input: CreateClientInput, secret: string = randomUUID()): string {
    const id: string = randomUUID();
    this.clients.set(id, { representation: { ...input, id }, secret, roles: new Map() });
    return id;
  }

  private effectiveRealmRoles(user: MockUser): string[] {
    const roles = new Set(user.realmRoles);
    for (const groupId of user.groups) {
      for (const role of this.groups.get(groupId)?.realmRoles ?? []) roles.add(role);
    }
    return [...roles];
  }

  private async issueForUser(user: MockUser, sessionId: string, scope: string | undefined, clientId: string): Promise<string> {
    const representation = user.representation;
    const clientRoles = Object.fromEntries([...user.clientRoles].map(([client, roles]) => [client, [...roles]]));
    return this.issueToken({
      sub: representation.id,
      username: representation.username,
      ...(representation.email === undefined ? {} : { email: representation.email, emailVerified: representation.emailVerified ?? false }),
      ...(representation.firstName === undefined ? {} : { givenName: representation.firstName }),
      ...(representation.lastName === undefined ? {} : { familyName: representation.lastName }),
      realmRoles: this.effectiveRealmRoles(user),
      clientRoles,
      scopes: scope === undefined ? ['openid', 'profile', 'email'] : scope.split(' '),
      sessionId,
      clientId,
    });
  }

  private async tokenSetFor(user: MockUser, sessionId: string, scope?: string): Promise<TokenSet> {
    const refreshToken = randomUUID();
    this.refreshTokens.set(refreshToken, sessionId);
    return {
      accessToken: await this.issueForUser(user, sessionId, scope, this.clientId),
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: this.lifespan,
      refreshExpiresIn: 1800,
      sessionState: sessionId,
      ...(scope === undefined ? {} : { scope }),
    };
  }

  private openSession(user: MockUser): string {
    const id = randomUUID();
    const now = Date.now();
    this.sessions.set(id, {
      id,
      userId: user.representation.id,
      username: user.representation.username,
      clientId: this.clientId,
      start: now,
      lastAccess: now,
    });
    return id;
  }

  private requireUser(userId: string): MockUser {
    const user = this.users.get(userId);
    if (user === undefined) throw new KeycloakResourceNotFoundError({ userId });
    return user;
  }

  async getToken(username: string, password: string, options: PasswordGrantOptions = {}): Promise<TokenSet> {
    const user = [...this.users.values()].find((candidate) => candidate.representation.username === username);
    if (user === undefined || user.password !== password || user.representation.enabled === false) {
      if (user !== undefined) user.failures += 1;
      throw new KeycloakInvalidCredentialsError({ status: 401 });
    }
    user.failures = 0;
    return this.tokenSetFor(user, this.openSession(user), options.scope);
  }

  async getClientCredentialsToken(options: ClientCredentialsOptions = {}): Promise<TokenSet> {
    return {
      accessToken: await this.issueToken({
        sub: `service-account-${this.clientId}`,
        username: `service-account-${this.clientId}`,
        scopes: options.scope === undefined ? ['openid'] : options.scope.split(' '),
      }),
      tokenType: 'Bearer',
      expiresIn: this.lifespan,
    };
  }

  async getTokenFromCode(code: string, _redirectUri?: string, _codeVerifier?: string): Promise<TokenSet> {
    const user = this.users.get(code);
    if (user === undefined) throw new KeycloakInvalidCredentialsError({ status: 400 });
    return this.tokenSetFor(user, this.openSession(user));
  }

  async refreshToken(refreshToken: string): Promise<TokenSet> {
    const sessionId = this.refreshTokens.get(refreshToken);
    const session = sessionId === undefined ? undefined : this.sessions.get(sessionId);
    if (sessionId === undefined || session === undefined) throw new KeycloakInvalidCredentialsError({ status: 400 });
    this.refreshTokens.delete(refreshToken);
    session.lastAccess = Date.now();
    return this.tokenSetFor(this.requireUser(session.userId), sessionId);
  }

  async exchangeToken(subjectToken: string, options: TokenExchangeOptions = {}): Promise<TokenSet> {
    const subject = await this.verifier.verify(subjectToken);
    let user: MockUser | undefined;
    if (options.requestedSubject !== undefined) {
      user = this.users.get(options.requestedSubject) ??
        [...this.users.values()].find((candidate) => candidate.representation.username === options.requestedSubject);
      if (user === undefined) throw new KeycloakResourceNotFoundError({ requestedSubject: options.requestedSubject });
    }
    const accessToken =
      user === undefined
        ? await this.issueToken({
            sub: String(subject.sub),
            ...(typeof subject['preferred_username'] === 'string' ? { username: subject['preferred_username'] } : {}),
            ...(options.audience === undefined ? {} : { audience: options.audience }),
            scopes: options.scope === undefined
              ? (typeof subject['scope'] === 'string' ? subject['scope'] : 'openid').split(' ')
              : options.scope.split(' '),
          })
        : await this.issueForUser(user, this.openSession(user), options.scope, this.clientId);
    return { accessToken, tokenType: 'Bearer', expiresIn: this.lifespan, issuedTokenType: 'urn:ietf:params:oauth:token-type:access_token' };
  }

  async logout(refreshToken: string): Promise<void> {
    const sessionId = this.refreshTokens.get(refreshToken);
    if (sessionId === undefined) throw new KeycloakInvalidCredentialsError({ status: 400 });
    this.endSession(sessionId);
    this.refreshTokens.delete(refreshToken);
  }

  async revokeToken(token: string, tokenType: TokenType = 'access_token'): Promise<void> {
    if (tokenType === 'refresh_token') {
      this.refreshTokens.delete(token);
      return;
    }
    this.revokedTokens.add(token);
  }

  async introspectToken(token: string): Promise<TokenIntrospection> {
    try {
      const claims = await this.verifier.verify(token);
      const sessionId = typeof claims['sid'] === 'string' ? claims['sid'] : undefined;
      const sessionEnded = sessionId !== undefined && this.endedSessions.has(sessionId);
      if (this.revokedTokens.has(token) || sessionEnded) return { active: false, claims: { active: false } };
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
    const claims = await this.verifier.verify(accessToken).catch((error: unknown) => {
      throw new KeycloakInvalidTokenError(undefined, { cause: error });
    });
    const user = this.users.get(String(claims.sub));
    return {
      sub: String(claims.sub),
      ...(user?.representation.username === undefined ? {} : { preferred_username: user.representation.username }),
      ...(user?.representation.email === undefined ? {} : { email: user.representation.email }),
    };
  }

  async verifyToken(accessToken: string, options: VerifyTokenOptions = {}): Promise<AuthenticatedUser> {
    const claims = await this.verifier.verify(accessToken, options.audience);
    if (options.remote === true && !(await this.introspectToken(accessToken)).active) {
      throw new KeycloakInvalidTokenError({ reason: 'token is not active' });
    }
    return AuthenticatedUser.fromClaims(claims);
  }

  async createUser(input: CreateUserInput): Promise<string> {
    if ([...this.users.values()].some((user) => user.representation.username === input.username.toLowerCase())) {
      throw new KeycloakResourceExistsError({ username: input.username });
    }
    if (input.email !== undefined && [...this.users.values()].some((user) => user.representation.email === input.email)) {
      throw new KeycloakResourceExistsError({ email: input.email });
    }
    const { password, temporaryPassword, groups, ...rest } = input;
    const id = randomUUID();
    this.users.set(id, {
      representation: { enabled: true, emailVerified: false, requiredActions: [], ...rest, username: input.username.toLowerCase(), id, createdTimestamp: Date.now() },
      password,
      temporaryPassword: temporaryPassword ?? false,
      realmRoles: new Set(),
      clientRoles: new Map(),
      groups: new Set(),
      failures: 0,
    });
    for (const path of groups ?? []) {
      const group = [...this.groups.values()].find((candidate) => candidate.path === path);
      if (group === undefined) throw new KeycloakResourceNotFoundError({ group: path });
      this.requireUser(id).groups.add(group.id);
    }
    return id;
  }

  async getUser(userId: string): Promise<KeycloakUser> {
    return { ...this.requireUser(userId).representation };
  }

  async getUserByUsername(username: string): Promise<KeycloakUser> {
    const user = [...this.users.values()].find((candidate) => candidate.representation.username === username.toLowerCase());
    if (user === undefined) throw new KeycloakResourceNotFoundError({ username });
    return { ...user.representation };
  }

  async getUserByEmail(email: string): Promise<KeycloakUser> {
    const user = [...this.users.values()].find((candidate) => candidate.representation.email?.toLowerCase() === email.toLowerCase());
    if (user === undefined) throw new KeycloakResourceNotFoundError({ email });
    return { ...user.representation };
  }

  private filterUsers(query: UserSearchQuery | undefined): KeycloakUser[] {
    const exact = query?.exact ?? false;
    return [...this.users.values()]
      .map((user) => user.representation)
      .filter((user) => {
        const searched =
          query?.search === undefined ||
          [user.username, user.email, user.firstName, user.lastName].some((value) => matches(value, query.search, false));
        return (
          searched &&
          matches(user.username, query?.username, exact) &&
          matches(user.email, query?.email, exact) &&
          matches(user.firstName, query?.firstName, exact) &&
          matches(user.lastName, query?.lastName, exact) &&
          (query?.enabled === undefined || user.enabled === query.enabled)
        );
      })
      .map((user) => ({ ...user }));
  }

  async searchUsers(query?: UserSearchQuery): Promise<KeycloakUser[]> {
    return page(this.filterUsers(query), query?.first, query?.max);
  }

  async countUsers(query?: UserSearchQuery): Promise<number> {
    return this.filterUsers(query).length;
  }

  async updateUser(userId: string, input: UpdateUserInput): Promise<void> {
    const user = this.requireUser(userId);
    user.representation = { ...user.representation, ...input };
  }

  async deleteUser(userId: string): Promise<void> {
    this.requireUser(userId);
    this.users.delete(userId);
    for (const session of [...this.sessions.values()]) {
      if (session.userId === userId) this.endSession(session.id);
    }
  }

  async setUserEnabled(userId: string, enabled: boolean): Promise<void> {
    this.requireUser(userId).representation.enabled = enabled;
  }

  async setPassword(userId: string, password: string, temporary = false): Promise<void> {
    const user = this.requireUser(userId);
    user.password = password;
    user.temporaryPassword = temporary;
  }

  async getUserCredentials(userId: string): Promise<KeycloakCredential[]> {
    return this.requireUser(userId).password === undefined ? [] : [{ id: `${userId}-password`, type: 'password' }];
  }

  async deleteUserCredential(userId: string, credentialId: string): Promise<void> {
    const user = this.requireUser(userId);
    if (credentialId !== `${userId}-password` || user.password === undefined) {
      throw new KeycloakResourceNotFoundError({ credentialId });
    }
    user.password = undefined;
  }

  async getUserSessions(userId: string): Promise<KeycloakSession[]> {
    this.requireUser(userId);
    return [...this.sessions.values()].filter((session) => session.userId === userId).map((session) => this.toSession(session));
  }

  private toSession(session: MockSession): KeycloakSession {
    return {
      id: session.id,
      userId: session.userId,
      username: session.username,
      start: session.start,
      lastAccess: session.lastAccess,
      clients: { [session.clientId]: session.clientId },
    };
  }

  async logoutUser(userId: string): Promise<void> {
    this.requireUser(userId);
    for (const session of [...this.sessions.values()]) {
      if (session.userId === userId) this.endSession(session.id);
    }
  }

  private endSession(sessionId: string): void {
    this.endedSessions.add(sessionId);
    this.sessions.delete(sessionId);
  }

  async deleteSession(sessionId: string): Promise<void> {
    if (!this.sessions.has(sessionId)) throw new KeycloakResourceNotFoundError({ sessionId });
    this.endSession(sessionId);
  }

  async getClientSessions(clientId: string, first?: number, max?: number): Promise<KeycloakSession[]> {
    this.clientByClientId(clientId);
    return page(
      [...this.sessions.values()].filter((session) => session.clientId === clientId).map((session) => this.toSession(session)),
      first,
      max,
    );
  }

  async listRealmRoles(search?: string): Promise<KeycloakRole[]> {
    return [...this.realmRoles.values()].filter((role) => matches(role.name, search, false)).map((role) => ({ ...role }));
  }

  async getRealmRole(name: string): Promise<KeycloakRole> {
    const role = this.realmRoles.get(name);
    if (role === undefined) throw new KeycloakResourceNotFoundError({ role: name });
    return { ...role };
  }

  async createRealmRole(role: KeycloakRole): Promise<void> {
    if (this.realmRoles.has(role.name)) throw new KeycloakResourceExistsError({ role: role.name });
    this.realmRoles.set(role.name, { ...role, id: randomUUID(), clientRole: false });
  }

  async deleteRealmRole(name: string): Promise<void> {
    await this.getRealmRole(name);
    this.realmRoles.delete(name);
    for (const user of this.users.values()) user.realmRoles.delete(name);
    for (const group of this.groups.values()) group.realmRoles.delete(name);
  }

  private clientByClientId(clientId: string): MockClient {
    const client = [...this.clients.values()].find((candidate) => candidate.representation.clientId === clientId);
    if (client === undefined) throw new KeycloakResourceNotFoundError({ clientId });
    return client;
  }

  async listClientRoles(clientId: string): Promise<KeycloakRole[]> {
    return [...this.clientByClientId(clientId).roles.values()].map((role) => ({ ...role }));
  }

  async createClientRole(clientId: string, role: KeycloakRole): Promise<void> {
    const client = this.clientByClientId(clientId);
    if (client.roles.has(role.name)) throw new KeycloakResourceExistsError({ role: role.name });
    client.roles.set(role.name, { ...role, id: randomUUID(), clientRole: true });
  }

  async deleteClientRole(clientId: string, name: string): Promise<void> {
    const client = this.clientByClientId(clientId);
    if (!client.roles.delete(name)) throw new KeycloakResourceNotFoundError({ role: name });
    for (const user of this.users.values()) user.clientRoles.get(clientId)?.delete(name);
  }

  async getUserRoles(userId: string): Promise<UserRoleMappings> {
    const user = this.requireUser(userId);
    return {
      realmRoles: [...user.realmRoles],
      clientRoles: Object.fromEntries([...user.clientRoles].filter(([, roles]) => roles.size > 0).map(([client, roles]) => [client, [...roles]])),
    };
  }

  async assignRealmRoles(userId: string, roles: readonly string[]): Promise<void> {
    const user = this.requireUser(userId);
    for (const role of roles) await this.getRealmRole(role);
    for (const role of roles) user.realmRoles.add(role);
  }

  async unassignRealmRoles(userId: string, roles: readonly string[]): Promise<void> {
    const user = this.requireUser(userId);
    for (const role of roles) await this.getRealmRole(role);
    for (const role of roles) user.realmRoles.delete(role);
  }

  async assignClientRoles(userId: string, clientId: string, roles: readonly string[]): Promise<void> {
    const user = this.requireUser(userId);
    const client = this.clientByClientId(clientId);
    for (const role of roles) {
      if (!client.roles.has(role)) throw new KeycloakResourceNotFoundError({ role });
    }
    const assigned = user.clientRoles.get(clientId) ?? new Set<string>();
    for (const role of roles) assigned.add(role);
    user.clientRoles.set(clientId, assigned);
  }

  async unassignClientRoles(userId: string, clientId: string, roles: readonly string[]): Promise<void> {
    const user = this.requireUser(userId);
    const client = this.clientByClientId(clientId);
    for (const role of roles) {
      if (!client.roles.has(role)) throw new KeycloakResourceNotFoundError({ role });
    }
    for (const role of roles) user.clientRoles.get(clientId)?.delete(role);
  }

  private toGroup(group: MockGroup): KeycloakGroup {
    return {
      id: group.id,
      name: group.name,
      path: group.path,
      attributes: { ...group.attributes },
      subGroups: [...this.groups.values()].filter((child) => child.parentId === group.id).map((child) => this.toGroup(child)),
    };
  }

  private requireGroup(groupId: string): MockGroup {
    const group = this.groups.get(groupId);
    if (group === undefined) throw new KeycloakResourceNotFoundError({ groupId });
    return group;
  }

  async listGroups(query?: GroupSearchQuery): Promise<KeycloakGroup[]> {
    const groups = [...this.groups.values()]
      .filter((group) => group.parentId === undefined && matches(group.name, query?.search, query?.exact ?? false))
      .map((group) => this.toGroup(group));
    return page(groups, query?.first, query?.max);
  }

  async getGroup(groupId: string): Promise<KeycloakGroup> {
    return this.toGroup(this.requireGroup(groupId));
  }

  async createGroup(name: string, parentId?: string): Promise<string> {
    const parent = parentId === undefined ? undefined : this.requireGroup(parentId);
    const path = `${parent?.path ?? ''}/${name}`;
    if ([...this.groups.values()].some((group) => group.path === path)) throw new KeycloakResourceExistsError({ name });
    const id = randomUUID();
    this.groups.set(id, { id, name, path, parentId, attributes: {}, realmRoles: new Set() });
    return id;
  }

  async updateGroup(groupId: string, input: { name?: string; attributes?: Record<string, string[]> }): Promise<void> {
    const group = this.requireGroup(groupId);
    if (input.name !== undefined) {
      group.path = `${group.path.slice(0, group.path.lastIndexOf('/'))}/${input.name}`;
      group.name = input.name;
    }
    if (input.attributes !== undefined) group.attributes = input.attributes;
  }

  async deleteGroup(groupId: string): Promise<void> {
    this.requireGroup(groupId);
    const doomed = new Set<string>([groupId]);
    for (const group of this.groups.values()) {
      if (group.parentId !== undefined && doomed.has(group.parentId)) doomed.add(group.id);
    }
    for (const id of doomed) {
      this.groups.delete(id);
      for (const user of this.users.values()) user.groups.delete(id);
    }
  }

  async getGroupMembers(groupId: string, first?: number, max?: number): Promise<KeycloakUser[]> {
    this.requireGroup(groupId);
    return page(
      [...this.users.values()].filter((user) => user.groups.has(groupId)).map((user) => ({ ...user.representation })),
      first,
      max,
    );
  }

  async addUserToGroup(userId: string, groupId: string): Promise<void> {
    const user = this.requireUser(userId);
    this.requireGroup(groupId);
    user.groups.add(groupId);
  }

  async removeUserFromGroup(userId: string, groupId: string): Promise<void> {
    const user = this.requireUser(userId);
    this.requireGroup(groupId);
    user.groups.delete(groupId);
  }

  async getUserGroups(userId: string): Promise<KeycloakGroup[]> {
    const user = this.requireUser(userId);
    return [...user.groups].map((id) => this.toGroup(this.requireGroup(id)));
  }

  async assignGroupRealmRoles(groupId: string, roles: readonly string[]): Promise<void> {
    const group = this.requireGroup(groupId);
    for (const role of roles) await this.getRealmRole(role);
    for (const role of roles) group.realmRoles.add(role);
  }

  async unassignGroupRealmRoles(groupId: string, roles: readonly string[]): Promise<void> {
    const group = this.requireGroup(groupId);
    for (const role of roles) await this.getRealmRole(role);
    for (const role of roles) group.realmRoles.delete(role);
  }

  async setRequiredActions(userId: string, actions: readonly string[]): Promise<void> {
    this.requireUser(userId).representation.requiredActions = [...actions];
  }

  async addRequiredActions(userId: string, actions: readonly string[]): Promise<void> {
    const user = this.requireUser(userId);
    user.representation.requiredActions = [...new Set([...(user.representation.requiredActions ?? []), ...actions])];
  }

  async listRequiredActionProviders(): Promise<RequiredActionProvider[]> {
    return [...this.requiredActionProviders.values()].map((provider) => ({ ...provider }));
  }

  async updateRequiredActionProvider(
    alias: string,
    input: { enabled?: boolean; defaultAction?: boolean; priority?: number },
  ): Promise<void> {
    const provider = this.requiredActionProviders.get(alias);
    if (provider === undefined) throw new KeycloakResourceNotFoundError({ alias });
    this.requiredActionProviders.set(alias, { ...provider, ...input });
  }

  async executeActionsEmail(userId: string, actions: readonly string[], _options?: ExecuteActionsEmailOptions): Promise<void> {
    const user = this.requireUser(userId);
    if (user.representation.email === undefined) {
      throw new KeycloakInsufficientPermissionsError({ reason: 'user has no email address' });
    }
    this.sentEmails.push({ userId, kind: 'execute-actions', actions: [...actions] });
  }

  async sendVerifyEmail(userId: string, _options?: SendVerifyEmailOptions): Promise<void> {
    const user = this.requireUser(userId);
    if (user.representation.email === undefined) {
      throw new KeycloakInsufficientPermissionsError({ reason: 'user has no email address' });
    }
    this.sentEmails.push({ userId, kind: 'verify-email', actions: ['VERIFY_EMAIL'] });
  }

  async listClients(query?: { clientId?: string; search?: boolean; first?: number; max?: number }): Promise<KeycloakClient[]> {
    const clients = [...this.clients.values()]
      .map((client) => client.representation)
      .filter((client) => matches(client.clientId, query?.clientId, query?.search !== true))
      .map((client) => ({ ...client }));
    return page(clients, query?.first, query?.max);
  }

  private requireClient(id: string): MockClient {
    const client = this.clients.get(id);
    if (client === undefined) throw new KeycloakResourceNotFoundError({ id });
    return client;
  }

  async getClient(id: string): Promise<KeycloakClient> {
    return { ...this.requireClient(id).representation };
  }

  async getClientByClientId(clientId: string): Promise<KeycloakClient> {
    return { ...this.clientByClientId(clientId).representation };
  }

  async createClient(input: CreateClientInput): Promise<string> {
    if ([...this.clients.values()].some((client) => client.representation.clientId === input.clientId)) {
      throw new KeycloakResourceExistsError({ clientId: input.clientId });
    }
    return this.registerClient(input);
  }

  async updateClient(id: string, input: Partial<CreateClientInput>): Promise<void> {
    const client = this.requireClient(id);
    client.representation = { ...client.representation, ...input, id };
  }

  async deleteClient(id: string): Promise<void> {
    this.requireClient(id);
    this.clients.delete(id);
  }

  async getClientSecret(id: string): Promise<string> {
    return this.requireClient(id).secret;
  }

  async regenerateClientSecret(id: string): Promise<string> {
    const client = this.requireClient(id);
    client.secret = randomUUID();
    return client.secret;
  }

  async getServiceAccountUser(id: string): Promise<KeycloakUser> {
    const client = this.requireClient(id);
    if (client.representation.serviceAccountsEnabled !== true) {
      throw new KeycloakResourceNotFoundError({ id, reason: 'service accounts are not enabled' });
    }
    return { id: `service-account-${client.representation.clientId}`, username: `service-account-${client.representation.clientId}`, enabled: true };
  }

  async getRealm(): Promise<KeycloakRealm> {
    return { ...this.realmRepresentation };
  }

  async updateRealm(input: Partial<KeycloakRealm>): Promise<void> {
    this.realmRepresentation = { ...this.realmRepresentation, ...input, realm: this.realm };
  }

  async getRealmKeys(): Promise<RealmKey[]> {
    return [{ kid: 'mock-key', algorithm: 'ES256', type: 'EC', status: 'ACTIVE', use: 'SIG' }];
  }

  async getBruteForceStatus(userId: string): Promise<BruteForceStatus> {
    const user = this.requireUser(userId);
    return { numFailures: user.failures, disabled: false };
  }

  async clearBruteForce(userId: string): Promise<void> {
    this.requireUser(userId).failures = 0;
  }
}
