import { adminGet, adminList } from '../../internal/admin-requests.js';
import { segment } from '../../internal/payload.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { authzPath } from '../authorization/authorization-path.js';
import type { AuthzPolicy, AuthzQuery, AuthzResource, AuthzScope } from '../authorization/authorization.types.js';
import { authzCreate, authzSearch } from '../authorization/authz-requests.js';
import { AuthzScopesPort } from './authz-scopes.port.js';

export class AuthzScopesAdapter extends AuthzScopesPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  create(clientUuid: string, scope: AuthzScope): Promise<AuthzScope> {
    return authzCreate(this.connection, authzPath(clientUuid, '/scope'), scope);
  }

  list(clientUuid: string): Promise<AuthzScope[]> {
    return adminList(this.connection, authzPath(clientUuid, '/scope'));
  }

  listFiltered(clientUuid: string, query: AuthzQuery): Promise<AuthzScope[]> {
    return adminList(this.connection, authzPath(clientUuid, '/scope'), query);
  }

  search(clientUuid: string, name: string): Promise<AuthzScope> {
    return authzSearch(this.connection, authzPath(clientUuid, '/scope/search'), name);
  }

  get(clientUuid: string, scopeId: string): Promise<AuthzScope> {
    return adminGet(this.connection, this.path(clientUuid, scopeId));
  }

  async update(clientUuid: string, scopeId: string, scope: AuthzScope): Promise<void> {
    await this.connection.admin('PUT', this.path(clientUuid, scopeId), { json: { ...scope, id: scopeId } });
  }

  async delete(clientUuid: string, scopeId: string): Promise<void> {
    await this.connection.admin('DELETE', this.path(clientUuid, scopeId));
  }

  listPermissions(clientUuid: string, scopeId: string): Promise<AuthzPolicy[]> {
    return adminList(this.connection, this.path(clientUuid, scopeId, '/permissions'));
  }

  listResources(clientUuid: string, scopeId: string): Promise<AuthzResource[]> {
    return adminList(this.connection, this.path(clientUuid, scopeId, '/resources'));
  }

  private path(clientUuid: string, scopeId: string, suffix = ''): string {
    return authzPath(clientUuid, `/scope/${segment(scopeId)}${suffix}`);
  }
}
