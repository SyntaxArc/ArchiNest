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

export interface FederatedIdentity {
  identityProvider?: string;
  userId?: string;
  userName?: string;
}

export interface UserConsent {
  clientId?: string;
  grantedClientScopes?: string[];
  createdDate?: number;
  lastUpdatedDate?: number;
}

export interface UserProfileAttribute {
  name: string;
  displayName?: string;
  validations?: Record<string, unknown>;
  permissions?: Record<string, string[]>;
  [key: string]: unknown;
}

export interface UserProfileConfig {
  attributes: UserProfileAttribute[];
  groups?: Record<string, unknown>[];
  unmanagedAttributePolicy?: string;
}

export interface ImpersonationResult {
  sameRealm?: boolean;
  redirect?: string;
}

export interface UserGroupQuery {
  search?: string;
  first?: number;
  max?: number;
  briefRepresentation?: boolean;
}
