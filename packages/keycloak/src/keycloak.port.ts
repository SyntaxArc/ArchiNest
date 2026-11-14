import type { JSONWebKeySet } from 'jose';
import type { AuthenticatedUser } from './authenticated-user.js';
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

export abstract class KeycloakPort {
  abstract getToken(username: string, password: string, options?: PasswordGrantOptions): Promise<TokenSet>;
  abstract getClientCredentialsToken(options?: ClientCredentialsOptions): Promise<TokenSet>;
  abstract getTokenFromCode(code: string, redirectUri: string, codeVerifier?: string): Promise<TokenSet>;
  abstract refreshToken(refreshToken: string): Promise<TokenSet>;
  abstract exchangeToken(subjectToken: string, options?: TokenExchangeOptions): Promise<TokenSet>;
  abstract logout(refreshToken: string): Promise<void>;
  abstract revokeToken(token: string, tokenType?: TokenType): Promise<void>;
  abstract introspectToken(token: string): Promise<TokenIntrospection>;
  abstract getUserInfo(accessToken: string): Promise<KeycloakUserInfo>;
  abstract verifyToken(accessToken: string, options?: VerifyTokenOptions): Promise<AuthenticatedUser>;
  abstract getJwks(): Promise<JSONWebKeySet>;
  abstract getWellKnownConfiguration(): Promise<Record<string, unknown>>;
  abstract check(): Promise<KeycloakHealth>;

  abstract createUser(input: CreateUserInput): Promise<string>;
  abstract getUser(userId: string): Promise<KeycloakUser>;
  abstract getUserByUsername(username: string): Promise<KeycloakUser>;
  abstract getUserByEmail(email: string): Promise<KeycloakUser>;
  abstract searchUsers(query?: UserSearchQuery): Promise<KeycloakUser[]>;
  abstract countUsers(query?: UserSearchQuery): Promise<number>;
  abstract updateUser(userId: string, input: UpdateUserInput): Promise<void>;
  abstract deleteUser(userId: string): Promise<void>;
  abstract setUserEnabled(userId: string, enabled: boolean): Promise<void>;
  abstract setPassword(userId: string, password: string, temporary?: boolean): Promise<void>;
  abstract getUserCredentials(userId: string): Promise<KeycloakCredential[]>;
  abstract deleteUserCredential(userId: string, credentialId: string): Promise<void>;

  abstract getUserSessions(userId: string): Promise<KeycloakSession[]>;
  abstract logoutUser(userId: string): Promise<void>;
  abstract deleteSession(sessionId: string): Promise<void>;
  abstract getClientSessions(clientId: string, first?: number, max?: number): Promise<KeycloakSession[]>;

  abstract listRealmRoles(search?: string): Promise<KeycloakRole[]>;
  abstract getRealmRole(name: string): Promise<KeycloakRole>;
  abstract createRealmRole(role: KeycloakRole): Promise<void>;
  abstract deleteRealmRole(name: string): Promise<void>;
  abstract listClientRoles(clientId: string): Promise<KeycloakRole[]>;
  abstract createClientRole(clientId: string, role: KeycloakRole): Promise<void>;
  abstract deleteClientRole(clientId: string, name: string): Promise<void>;
  abstract getUserRoles(userId: string): Promise<UserRoleMappings>;
  abstract assignRealmRoles(userId: string, roles: readonly string[]): Promise<void>;
  abstract unassignRealmRoles(userId: string, roles: readonly string[]): Promise<void>;
  abstract assignClientRoles(userId: string, clientId: string, roles: readonly string[]): Promise<void>;
  abstract unassignClientRoles(userId: string, clientId: string, roles: readonly string[]): Promise<void>;

  abstract listGroups(query?: GroupSearchQuery): Promise<KeycloakGroup[]>;
  abstract getGroup(groupId: string): Promise<KeycloakGroup>;
  abstract createGroup(name: string, parentId?: string): Promise<string>;
  abstract updateGroup(groupId: string, input: { name?: string; attributes?: Record<string, string[]> }): Promise<void>;
  abstract deleteGroup(groupId: string): Promise<void>;
  abstract getGroupMembers(groupId: string, first?: number, max?: number): Promise<KeycloakUser[]>;
  abstract addUserToGroup(userId: string, groupId: string): Promise<void>;
  abstract removeUserFromGroup(userId: string, groupId: string): Promise<void>;
  abstract getUserGroups(userId: string): Promise<KeycloakGroup[]>;
  abstract assignGroupRealmRoles(groupId: string, roles: readonly string[]): Promise<void>;
  abstract unassignGroupRealmRoles(groupId: string, roles: readonly string[]): Promise<void>;

  abstract setRequiredActions(userId: string, actions: readonly string[]): Promise<void>;
  abstract addRequiredActions(userId: string, actions: readonly string[]): Promise<void>;
  abstract listRequiredActionProviders(): Promise<RequiredActionProvider[]>;
  abstract updateRequiredActionProvider(
    alias: string,
    input: { enabled?: boolean; defaultAction?: boolean; priority?: number },
  ): Promise<void>;

  abstract executeActionsEmail(
    userId: string,
    actions: readonly string[],
    options?: ExecuteActionsEmailOptions,
  ): Promise<void>;
  abstract sendVerifyEmail(userId: string, options?: SendVerifyEmailOptions): Promise<void>;

  abstract listClients(query?: { clientId?: string; search?: boolean; first?: number; max?: number }): Promise<KeycloakClient[]>;
  abstract getClient(id: string): Promise<KeycloakClient>;
  abstract getClientByClientId(clientId: string): Promise<KeycloakClient>;
  abstract createClient(input: CreateClientInput): Promise<string>;
  abstract updateClient(id: string, input: Partial<CreateClientInput>): Promise<void>;
  abstract deleteClient(id: string): Promise<void>;
  abstract getClientSecret(id: string): Promise<string>;
  abstract regenerateClientSecret(id: string): Promise<string>;
  abstract getServiceAccountUser(id: string): Promise<KeycloakUser>;

  abstract getRealm(): Promise<KeycloakRealm>;
  abstract updateRealm(input: Partial<KeycloakRealm>): Promise<void>;
  abstract getRealmKeys(): Promise<RealmKey[]>;
  abstract getBruteForceStatus(userId: string): Promise<BruteForceStatus>;
  abstract clearBruteForce(userId: string): Promise<void>;

  enableUser(userId: string): Promise<void> {
    return this.setUserEnabled(userId, true);
  }

  disableUser(userId: string): Promise<void> {
    return this.setUserEnabled(userId, false);
  }

  resetPassword(userId: string, password: string): Promise<void> {
    return this.setPassword(userId, password, true);
  }

  sendPasswordResetEmail(userId: string, options?: ExecuteActionsEmailOptions): Promise<void> {
    return this.executeActionsEmail(userId, ['UPDATE_PASSWORD'], options);
  }
}
