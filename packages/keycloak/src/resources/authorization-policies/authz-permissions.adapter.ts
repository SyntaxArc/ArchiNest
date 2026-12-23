import { adminGet, adminList } from '../../internal/admin-requests.js';
import { segment } from '../../internal/payload.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { authzPath } from '../authorization/authorization-path.js';
import type { AuthzPolicy, AuthzPolicyProvider, AuthzQuery } from '../authorization/authorization.types.js';
import { authzCreate, authzSearch } from '../authorization/authz-requests.js';
import { AuthzPermissionsPort } from './authz-permissions.port.js';

export class AuthzPermissionsAdapter extends AuthzPermissionsPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  createResourceBased(clientUuid: string, permission: AuthzPolicy, skipExists?: boolean): Promise<AuthzPolicy> {
    const json = { type: 'resource', ...permission };
    return authzCreate(this.connection, authzPath(clientUuid, '/permission/resource'), json, skipExists);
  }

  createScopeBased(clientUuid: string, permission: AuthzPolicy): Promise<AuthzPolicy> {
    return authzCreate(this.connection, authzPath(clientUuid, '/permission/scope'), { type: 'scope', ...permission });
  }

  list(clientUuid: string): Promise<AuthzPolicy[]> {
    return adminList(this.connection, authzPath(clientUuid, '/permission'), { max: -1 });
  }

  listFiltered(clientUuid: string, query: AuthzQuery): Promise<AuthzPolicy[]> {
    return adminList(this.connection, authzPath(clientUuid, '/permission'), query);
  }

  search(clientUuid: string, name: string): Promise<AuthzPolicy> {
    return authzSearch(this.connection, authzPath(clientUuid, '/permission/search'), name);
  }

  getScopeBased(clientUuid: string, permissionId: string): Promise<AuthzPolicy> {
    return adminGet(this.connection, authzPath(clientUuid, `/permission/scope/${segment(permissionId)}`));
  }

  async updateScopeBased(clientUuid: string, permissionId: string, permission: AuthzPolicy): Promise<void> {
    await this.put(clientUuid, 'scope', permissionId, permission);
  }

  async updateResourceBased(clientUuid: string, permissionId: string, permission: AuthzPolicy): Promise<void> {
    await this.put(clientUuid, 'resource', permissionId, permission);
  }

  listProviders(clientUuid: string): Promise<AuthzPolicyProvider[]> {
    return adminList(this.connection, authzPath(clientUuid, '/permission/providers'));
  }

  private async put(clientUuid: string, type: string, permissionId: string, permission: AuthzPolicy): Promise<void> {
    const path = authzPath(clientUuid, `/permission/${type}/${segment(permissionId)}`);
    await this.connection.admin('PUT', path, { json: permission });
  }
}
