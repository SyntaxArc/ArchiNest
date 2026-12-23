import type { KeycloakRole, RoleQuery } from '../roles/roles.types.js';
import type { ManagementPermission } from '../shared/management-permission.types.js';

export abstract class RolesByIdPort {
  abstract get(roleId: string): Promise<KeycloakRole>;
  abstract update(roleId: string, input: Partial<KeycloakRole>): Promise<void>;
  abstract delete(roleId: string): Promise<void>;
  abstract listComposites(roleId: string, query?: RoleQuery): Promise<KeycloakRole[]>;
  abstract listRealmComposites(roleId: string): Promise<KeycloakRole[]>;
  abstract listClientComposites(roleId: string, clientUuid: string): Promise<KeycloakRole[]>;
  abstract addComposites(roleId: string, roles: KeycloakRole[]): Promise<void>;
  abstract removeComposites(roleId: string, roles: KeycloakRole[]): Promise<void>;
  abstract getManagementPermissions(roleId: string): Promise<ManagementPermission>;
  abstract updateManagementPermissions(roleId: string, input: ManagementPermission): Promise<ManagementPermission>;
}
