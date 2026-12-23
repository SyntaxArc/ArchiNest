import type { AuthzPolicy, AuthzQuery, AuthzResource, AuthzScope } from '../authorization/authorization.types.js';

export abstract class AuthzResourcesPort {
  abstract create(clientUuid: string, resource: AuthzResource, skipExists?: boolean): Promise<AuthzResource>;
  abstract list(clientUuid: string): Promise<AuthzResource[]>;
  abstract listFiltered(clientUuid: string, query: AuthzQuery): Promise<AuthzResource[]>;
  abstract search(clientUuid: string, name: string): Promise<AuthzResource>;
  abstract get(clientUuid: string, resourceId: string): Promise<AuthzResource>;
  abstract update(clientUuid: string, resourceId: string, resource: AuthzResource): Promise<void>;
  abstract delete(clientUuid: string, resourceId: string): Promise<void>;
  abstract getAttributes(clientUuid: string, resourceId: string): Promise<Record<string, string[]>>;
  abstract listPermissions(clientUuid: string, resourceId: string): Promise<AuthzPolicy[]>;
  abstract listScopes(clientUuid: string, resourceId: string): Promise<AuthzScope[]>;
}
