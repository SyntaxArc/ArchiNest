import { adminGet, adminList } from '../../internal/admin-requests.js';
import { segment } from '../../internal/payload.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { authzPath } from '../authorization/authorization-path.js';
import type {
  AuthzPolicy,
  AuthzPolicyProvider,
  AuthzQuery,
  AuthzResource,
  AuthzScope,
} from '../authorization/authorization.types.js';
import { authzCreate, authzSearch } from '../authorization/authz-requests.js';
import { AuthzPoliciesPort } from './authz-policies.port.js';

export class AuthzPoliciesAdapter extends AuthzPoliciesPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  create(clientUuid: string, policy: AuthzPolicy, skipExists?: boolean): Promise<AuthzPolicy> {
    return authzCreate(this.connection, authzPath(clientUuid, '/policy'), policy, skipExists);
  }

  createRolePolicy(clientUuid: string, policy: AuthzPolicy, skipExists?: boolean): Promise<AuthzPolicy> {
    const json = { type: 'role', ...policy };
    return authzCreate(this.connection, authzPath(clientUuid, '/policy/role'), json, skipExists);
  }

  createClientPolicy(clientUuid: string, policy: AuthzPolicy): Promise<AuthzPolicy> {
    return authzCreate(this.connection, authzPath(clientUuid, '/policy/client'), { type: 'client', ...policy });
  }

  list(clientUuid: string): Promise<AuthzPolicy[]> {
    return adminList(this.connection, authzPath(clientUuid, '/policy'), { max: -1 });
  }

  listFiltered(clientUuid: string, query: AuthzQuery): Promise<AuthzPolicy[]> {
    return adminList(this.connection, authzPath(clientUuid, '/policy'), query);
  }

  search(clientUuid: string, name: string): Promise<AuthzPolicy> {
    return authzSearch(this.connection, authzPath(clientUuid, '/policy/search'), name);
  }

  get(clientUuid: string, policyId: string): Promise<AuthzPolicy> {
    return adminGet(this.connection, this.path(clientUuid, policyId));
  }

  async delete(clientUuid: string, policyId: string): Promise<void> {
    await this.connection.admin('DELETE', this.path(clientUuid, policyId));
  }

  listClientPolicies(clientUuid: string): Promise<AuthzPolicy[]> {
    return adminList(this.connection, authzPath(clientUuid, '/policy/client'), { max: -1 });
  }

  listProviders(clientUuid: string): Promise<AuthzPolicyProvider[]> {
    return adminList(this.connection, authzPath(clientUuid, '/policy/providers'));
  }

  listAssociatedPolicies(clientUuid: string, policyId: string): Promise<AuthzPolicy[]> {
    return adminList(this.connection, this.path(clientUuid, policyId, '/associatedPolicies'));
  }

  listResources(clientUuid: string, policyId: string): Promise<AuthzResource[]> {
    return adminList(this.connection, this.path(clientUuid, policyId, '/resources'));
  }

  listScopes(clientUuid: string, policyId: string): Promise<AuthzScope[]> {
    return adminList(this.connection, this.path(clientUuid, policyId, '/scopes'));
  }

  private path(clientUuid: string, policyId: string, suffix = ''): string {
    return authzPath(clientUuid, `/policy/${segment(policyId)}${suffix}`);
  }
}
