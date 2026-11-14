export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  tokenType: string;
  expiresIn: number;
  refreshExpiresIn?: number;
  scope?: string;
  sessionState?: string;
  issuedTokenType?: string;
}

export interface PasswordGrantOptions {
  scope?: string;
  totp?: string;
}

export interface ClientCredentialsOptions {
  scope?: string;
}

export interface TokenExchangeOptions {
  audience?: string;
  scope?: string;
  requestedSubject?: string;
  requestedTokenType?: string;
  subjectTokenType?: string;
  subjectIssuer?: string;
}

export interface TokenIntrospection {
  active: boolean;
  sub?: string;
  username?: string;
  clientId?: string;
  scope?: string;
  exp?: number;
  iat?: number;
  claims: Readonly<Record<string, unknown>>;
}

export type KeycloakUserInfo = Readonly<Record<string, unknown>> & { readonly sub: string };

export type TokenType = 'access_token' | 'refresh_token';

export interface KeycloakUser {
  id: string;
  username: string;
  email?: string;
  emailVerified?: boolean;
  firstName?: string;
  lastName?: string;
  enabled?: boolean;
  createdTimestamp?: number;
  attributes?: Record<string, string[]>;
  requiredActions?: string[];
  [key: string]: unknown;
}

export interface CreateUserInput {
  username: string;
  email?: string;
  emailVerified?: boolean;
  firstName?: string;
  lastName?: string;
  enabled?: boolean;
  attributes?: Record<string, string[]>;
  requiredActions?: string[];
  password?: string;
  temporaryPassword?: boolean;
  groups?: string[];
}

export type UpdateUserInput = Partial<Omit<CreateUserInput, 'password' | 'temporaryPassword' | 'groups'>>;

export interface UserSearchQuery {
  search?: string;
  username?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  enabled?: boolean;
  exact?: boolean;
  first?: number;
  max?: number;
}

export interface KeycloakCredential {
  id: string;
  type: string;
  createdDate?: number;
  userLabel?: string;
  [key: string]: unknown;
}

export interface KeycloakRole {
  id?: string;
  name: string;
  description?: string;
  composite?: boolean;
  clientRole?: boolean;
  containerId?: string;
  attributes?: Record<string, string[]>;
  [key: string]: unknown;
}

export interface UserRoleMappings {
  realmRoles: string[];
  clientRoles: Record<string, string[]>;
}

export interface KeycloakGroup {
  id: string;
  name: string;
  path: string;
  subGroups?: KeycloakGroup[];
  attributes?: Record<string, string[]>;
  [key: string]: unknown;
}

export interface GroupSearchQuery {
  search?: string;
  first?: number;
  max?: number;
  exact?: boolean;
}

export interface KeycloakSession {
  id: string;
  username?: string;
  userId?: string;
  ipAddress?: string;
  start?: number;
  lastAccess?: number;
  clients?: Record<string, string>;
  [key: string]: unknown;
}

export interface CreateClientInput {
  clientId: string;
  name?: string;
  description?: string;
  enabled?: boolean;
  protocol?: string;
  publicClient?: boolean;
  serviceAccountsEnabled?: boolean;
  standardFlowEnabled?: boolean;
  directAccessGrantsEnabled?: boolean;
  redirectUris?: string[];
  webOrigins?: string[];
  rootUrl?: string;
  [key: string]: unknown;
}

export interface KeycloakClient extends CreateClientInput {
  id: string;
}

export interface KeycloakRealm {
  realm: string;
  enabled?: boolean;
  displayName?: string;
  sslRequired?: string;
  accessTokenLifespan?: number;
  ssoSessionIdleTimeout?: number;
  [key: string]: unknown;
}

export interface RequiredActionProvider {
  alias: string;
  name?: string;
  providerId?: string;
  enabled?: boolean;
  defaultAction?: boolean;
  priority?: number;
  [key: string]: unknown;
}

export interface ExecuteActionsEmailOptions {
  clientId?: string;
  redirectUri?: string;
  lifespanSeconds?: number;
}

export interface SendVerifyEmailOptions {
  clientId?: string;
  redirectUri?: string;
}

export interface BruteForceStatus {
  numFailures: number;
  disabled: boolean;
  lastIPFailure?: string;
  lastFailure?: number;
  [key: string]: unknown;
}

export interface RealmKey {
  kid: string;
  algorithm?: string;
  type?: string;
  status?: string;
  use?: string;
  [key: string]: unknown;
}

export interface KeycloakHealth {
  status: 'up' | 'down';
  latencyMs: number;
  issuer?: string;
  error?: string;
}

export interface VerifyTokenOptions {
  audience?: string | string[];
  remote?: boolean;
}
