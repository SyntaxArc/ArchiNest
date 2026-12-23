import type { KeycloakSession } from '../sessions/sessions.types.js';
import type {
  CreateUserInput,
  FederatedIdentity,
  ImpersonationResult,
  KeycloakCredential,
  KeycloakUser,
  UpdateUserInput,
  UserConsent,
  UserGroupQuery,
  UserProfileConfig,
  UserSearchQuery,
} from './users.types.js';

export abstract class UsersPort {
  abstract create(input: CreateUserInput): Promise<string>;
  abstract get(userId: string): Promise<KeycloakUser>;
  abstract getByUsername(username: string): Promise<KeycloakUser>;
  abstract getByEmail(email: string): Promise<KeycloakUser>;
  abstract search(query?: UserSearchQuery): Promise<KeycloakUser[]>;
  abstract count(query?: UserSearchQuery): Promise<number>;
  abstract update(userId: string, input: UpdateUserInput): Promise<void>;
  abstract delete(userId: string): Promise<void>;
  abstract setEnabled(userId: string, enabled: boolean): Promise<void>;
  abstract setPassword(userId: string, password: string, temporary?: boolean): Promise<void>;
  abstract listCredentials(userId: string): Promise<KeycloakCredential[]>;
  abstract deleteCredential(userId: string, credentialId: string): Promise<void>;

  abstract countGroups(userId: string, query?: UserGroupQuery): Promise<number>;
  abstract moveCredentialToFirst(userId: string, credentialId: string): Promise<void>;
  abstract moveCredentialAfter(userId: string, credentialId: string, previousCredentialId: string): Promise<void>;
  abstract disableCredentialTypes(userId: string, credentialTypes: string[]): Promise<void>;
  abstract listConfiguredCredentialTypes(userId: string): Promise<string[]>;
  abstract listConsents(userId: string): Promise<UserConsent[]>;
  abstract revokeConsent(userId: string, clientId: string): Promise<void>;
  abstract listFederatedIdentities(userId: string): Promise<FederatedIdentity[]>;
  abstract addFederatedIdentity(userId: string, provider: string, identity: FederatedIdentity): Promise<void>;
  abstract removeFederatedIdentity(userId: string, provider: string): Promise<void>;
  abstract listOfflineSessions(userId: string, clientUuid: string): Promise<KeycloakSession[]>;
  abstract getUnmanagedAttributes(userId: string): Promise<Record<string, string[]>>;
  abstract impersonate(userId: string): Promise<ImpersonationResult>;
  abstract getProfileConfig(): Promise<UserProfileConfig>;
  abstract updateProfileConfig(config: UserProfileConfig): Promise<UserProfileConfig>;
  abstract getProfileMetadata(): Promise<Record<string, unknown>>;

  enable(userId: string): Promise<void> {
    return this.setEnabled(userId, true);
  }

  disable(userId: string): Promise<void> {
    return this.setEnabled(userId, false);
  }

  resetPassword(userId: string, password: string): Promise<void> {
    return this.setPassword(userId, password, true);
  }
}
