import type { AuthzPolicy, AuthzPolicyProvider, AuthzQuery } from '../authorization/authorization.types.js';

export abstract class AuthzPermissionsPort {
  abstract createResourceBased(clientUuid: string, permission: AuthzPolicy, skipExists?: boolean): Promise<AuthzPolicy>;
  abstract createScopeBased(clientUuid: string, permission: AuthzPolicy): Promise<AuthzPolicy>;
  abstract list(clientUuid: string): Promise<AuthzPolicy[]>;
  abstract listFiltered(clientUuid: string, query: AuthzQuery): Promise<AuthzPolicy[]>;
  abstract search(clientUuid: string, name: string): Promise<AuthzPolicy>;
  abstract getScopeBased(clientUuid: string, permissionId: string): Promise<AuthzPolicy>;
  abstract updateScopeBased(clientUuid: string, permissionId: string, permission: AuthzPolicy): Promise<void>;
  abstract updateResourceBased(clientUuid: string, permissionId: string, permission: AuthzPolicy): Promise<void>;
  abstract listProviders(clientUuid: string): Promise<AuthzPolicyProvider[]>;
}
