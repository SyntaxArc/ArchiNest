import type { AuthzPolicy, AuthzQuery, AuthzResource, AuthzScope } from '../authorization/authorization.types.js';

export abstract class AuthzScopesPort {
  abstract create(clientUuid: string, scope: AuthzScope): Promise<AuthzScope>;
  abstract list(clientUuid: string): Promise<AuthzScope[]>;
  abstract listFiltered(clientUuid: string, query: AuthzQuery): Promise<AuthzScope[]>;
  abstract search(clientUuid: string, name: string): Promise<AuthzScope>;
  abstract get(clientUuid: string, scopeId: string): Promise<AuthzScope>;
  abstract update(clientUuid: string, scopeId: string, scope: AuthzScope): Promise<void>;
  abstract delete(clientUuid: string, scopeId: string): Promise<void>;
  abstract listPermissions(clientUuid: string, scopeId: string): Promise<AuthzPolicy[]>;
  abstract listResources(clientUuid: string, scopeId: string): Promise<AuthzResource[]>;
}
