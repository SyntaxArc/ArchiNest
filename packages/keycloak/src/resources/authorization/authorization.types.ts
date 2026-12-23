export type AuthzQuery = Record<string, string | number | boolean>;

export interface AuthzScope {
  id?: string;
  name?: string;
  displayName?: string;
  iconUri?: string;
}

export interface AuthzResource {
  _id?: string;
  name?: string;
  displayName?: string;
  type?: string;
  uri?: string;
  uris?: string[];
  scopes?: AuthzScope[];
  icon_uri?: string;
  owner?: Record<string, unknown>;
  ownerManagedAccess?: boolean;
  attributes?: Record<string, string[]>;
}

export interface AuthzPolicyRole {
  id?: string;
  required?: boolean;
}

export interface AuthzPolicy {
  id?: string;
  name?: string;
  description?: string;
  type?: string;
  logic?: string;
  decisionStrategy?: string;
  owner?: string;
  resourceType?: string;
  policies?: string[];
  resources?: string[];
  scopes?: string[];
  config?: Record<string, string>;
  roles?: AuthzPolicyRole[];
  clients?: string[];
  fetchRoles?: boolean;
}

export interface AuthzSettings {
  id?: string;
  clientId?: string;
  name?: string;
  allowRemoteResourceManagement?: boolean;
  policyEnforcementMode?: string;
  decisionStrategy?: string;
  resources?: AuthzResource[];
  policies?: AuthzPolicy[];
  scopes?: AuthzScope[];
  authorizationSchema?: Record<string, unknown>;
}

export interface AuthzEvaluationRequest {
  context?: Record<string, Record<string, string>>;
  resources?: AuthzResource[];
  resourceType?: string;
  clientId?: string;
  userId?: string;
  roleIds?: string[];
  entitlements?: boolean;
}

export interface AuthzPolicyResult {
  policy?: AuthzPolicy;
  status?: string;
  associatedPolicies?: AuthzPolicyResult[];
  scopes?: string[];
  resourceType?: string;
}

export interface AuthzEvaluationResult {
  resource?: AuthzResource;
  scopes?: AuthzScope[];
  policies?: AuthzPolicyResult[];
  status?: string;
  allowedScopes?: AuthzScope[];
  deniedScopes?: AuthzScope[];
}

export interface AuthzEvaluationResponse {
  results?: AuthzEvaluationResult[];
  entitlements?: boolean;
  status?: string;
  rpt?: Record<string, unknown>;
}

export interface AuthzPolicyProvider {
  type?: string;
  name?: string;
  group?: string;
  description?: string;
  code?: string;
}
