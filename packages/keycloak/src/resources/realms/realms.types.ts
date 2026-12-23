export interface KeycloakRealm {
  realm: string;
  enabled?: boolean;
  displayName?: string;
  sslRequired?: string;
  accessTokenLifespan?: number;
  ssoSessionIdleTimeout?: number;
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

export interface RealmEventsConfig {
  eventsEnabled?: boolean;
  eventsExpiration?: number;
  eventsListeners?: string[];
  enabledEventTypes?: string[];
  adminEventsEnabled?: boolean;
  adminEventsDetailsEnabled?: boolean;
}

export interface RealmEventQuery {
  type?: string;
  client?: string;
  user?: string;
  dateFrom?: string;
  dateTo?: string;
  ipAddress?: string;
  first?: number;
  max?: number;
}

export interface RealmAdminEventQuery {
  operationTypes?: string;
  resourceTypes?: string;
  resourcePath?: string;
  authRealm?: string;
  authClient?: string;
  authUser?: string;
  dateFrom?: string;
  dateTo?: string;
  first?: number;
  max?: number;
}

export interface RealmEvent {
  time?: number;
  type?: string;
  clientId?: string;
  userId?: string;
  error?: string;
  [key: string]: unknown;
}

export interface RealmAdminEvent {
  time?: number;
  operationType?: string;
  resourceType?: string;
  resourcePath?: string;
  [key: string]: unknown;
}

export interface ClientPolicies {
  policies?: Record<string, unknown>[];
  globalPolicies?: Record<string, unknown>[];
}

export interface ClientProfiles {
  profiles?: Record<string, unknown>[];
  globalProfiles?: Record<string, unknown>[];
}

export interface ClientTypes {
  realmClientTypes?: Record<string, unknown>[];
  globalClientTypes?: Record<string, unknown>[];
}

export interface PartialExportOptions {
  exportClients?: boolean;
  exportGroupsAndRoles?: boolean;
}

export interface PartialImportInput {
  ifResourceExists?: 'FAIL' | 'SKIP' | 'OVERWRITE';
  users?: Record<string, unknown>[];
  clients?: Record<string, unknown>[];
  groups?: Record<string, unknown>[];
  roles?: Record<string, unknown>;
  identityProviders?: Record<string, unknown>[];
}

export interface PartialImportResult {
  added?: number;
  skipped?: number;
  overwritten?: number;
  results?: Record<string, unknown>[];
}

export interface RealmCreation {
  realm: string;
  status: 'created' | 'already_exists';
}

export interface RealmKeys {
  active: Record<string, string>;
  keys: RealmKey[];
}
