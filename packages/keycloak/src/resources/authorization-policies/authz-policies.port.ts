import type {
  AuthzPolicy,
  AuthzPolicyProvider,
  AuthzQuery,
  AuthzResource,
  AuthzScope,
} from '../authorization/authorization.types.js';

export abstract class AuthzPoliciesPort {
  abstract create(clientUuid: string, policy: AuthzPolicy, skipExists?: boolean): Promise<AuthzPolicy>;
  abstract createRolePolicy(clientUuid: string, policy: AuthzPolicy, skipExists?: boolean): Promise<AuthzPolicy>;
  abstract createClientPolicy(clientUuid: string, policy: AuthzPolicy): Promise<AuthzPolicy>;
  abstract list(clientUuid: string): Promise<AuthzPolicy[]>;
  abstract listFiltered(clientUuid: string, query: AuthzQuery): Promise<AuthzPolicy[]>;
  abstract search(clientUuid: string, name: string): Promise<AuthzPolicy>;
  abstract get(clientUuid: string, policyId: string): Promise<AuthzPolicy>;
  abstract delete(clientUuid: string, policyId: string): Promise<void>;
  abstract listClientPolicies(clientUuid: string): Promise<AuthzPolicy[]>;
  abstract listProviders(clientUuid: string): Promise<AuthzPolicyProvider[]>;
  abstract listAssociatedPolicies(clientUuid: string, policyId: string): Promise<AuthzPolicy[]>;
  abstract listResources(clientUuid: string, policyId: string): Promise<AuthzResource[]>;
  abstract listScopes(clientUuid: string, policyId: string): Promise<AuthzScope[]>;
}
