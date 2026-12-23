import { adminGet, adminList } from '../../internal/admin-requests.js';
import { segment } from '../../internal/payload.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { authzPath } from '../authorization/authorization-path.js';
import type { AuthzPolicy, AuthzQuery, AuthzResource, AuthzScope } from '../authorization/authorization.types.js';
import { authzCreate, authzSearch } from '../authorization/authz-requests.js';
import { AuthzResourcesPort } from './authz-resources.port.js';

export class AuthzResourcesAdapter extends AuthzResourcesPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  create(clientUuid: string, resource: AuthzResource, skipExists?: boolean): Promise<AuthzResource> {
    return authzCreate(this.connection, authzPath(clientUuid, '/resource'), resource, skipExists);
  }

  list(clientUuid: string): Promise<AuthzResource[]> {
    return adminList(this.connection, authzPath(clientUuid, '/resource'), { max: -1 });
  }

  listFiltered(clientUuid: string, query: AuthzQuery): Promise<AuthzResource[]> {
    return adminList(this.connection, authzPath(clientUuid, '/resource'), query);
  }

  search(clientUuid: string, name: string): Promise<AuthzResource> {
    return authzSearch(this.connection, authzPath(clientUuid, '/resource/search'), name);
  }

  get(clientUuid: string, resourceId: string): Promise<AuthzResource> {
    return adminGet(this.connection, this.path(clientUuid, resourceId));
  }

  async update(clientUuid: string, resourceId: string, resource: AuthzResource): Promise<void> {
    await this.connection.admin('PUT', this.path(clientUuid, resourceId), { json: resource });
  }

  async delete(clientUuid: string, resourceId: string): Promise<void> {
    await this.connection.admin('DELETE', this.path(clientUuid, resourceId));
  }

  getAttributes(clientUuid: string, resourceId: string): Promise<Record<string, string[]>> {
    return adminGet(this.connection, this.path(clientUuid, resourceId, '/attributes'));
  }

  listPermissions(clientUuid: string, resourceId: string): Promise<AuthzPolicy[]> {
    return adminList(this.connection, this.path(clientUuid, resourceId, '/permissions'));
  }

  listScopes(clientUuid: string, resourceId: string): Promise<AuthzScope[]> {
    return adminList(this.connection, this.path(clientUuid, resourceId, '/scopes'));
  }

  private path(clientUuid: string, resourceId: string, suffix = ''): string {
    return authzPath(clientUuid, `/resource/${segment(resourceId)}${suffix}`);
  }
}
