import type { KeycloakGroup } from '../groups/groups.types.js';
import type { ManagementPermission } from '../shared/management-permission.types.js';
import type { KeycloakUser } from '../users/users.types.js';
import type { KeycloakRole, RoleQuery } from './roles.types.js';

export abstract class RolesPort {
  abstract listRealm(search?: string): Promise<KeycloakRole[]>;
  abstract listRealmFiltered(query: RoleQuery): Promise<KeycloakRole[]>;
  abstract getRealm(name: string): Promise<KeycloakRole>;
  abstract createRealm(role: KeycloakRole, skipExists?: boolean): Promise<void>;
  abstract updateRealm(name: string, input: Partial<KeycloakRole>): Promise<void>;
  abstract deleteRealm(name: string): Promise<void>;
  abstract listClient(clientId: string, query?: RoleQuery): Promise<KeycloakRole[]>;
  abstract getClient(clientId: string, name: string): Promise<KeycloakRole>;
  abstract createClient(clientId: string, role: KeycloakRole, skipExists?: boolean): Promise<void>;
  abstract updateClient(clientId: string, name: string, input: Partial<KeycloakRole>): Promise<void>;
  abstract deleteClient(clientId: string, name: string): Promise<void>;

  abstract listUsersWithRealmRole(name: string, query?: RoleQuery): Promise<KeycloakUser[]>;
  abstract listGroupsWithRealmRole(name: string, query?: RoleQuery): Promise<KeycloakGroup[]>;
  abstract listUsersWithClientRole(clientId: string, name: string, query?: RoleQuery): Promise<KeycloakUser[]>;
  abstract listGroupsWithClientRole(clientId: string, name: string, query?: RoleQuery): Promise<KeycloakGroup[]>;

  abstract getRealmManagementPermissions(name: string): Promise<ManagementPermission>;
  abstract updateRealmManagementPermissions(name: string, input: ManagementPermission): Promise<ManagementPermission>;
  abstract getClientManagementPermissions(clientId: string, name: string): Promise<ManagementPermission>;
  abstract updateClientManagementPermissions(
    clientId: string,
    name: string,
    input: ManagementPermission,
  ): Promise<ManagementPermission>;

  abstract hasRole(accessToken: string, role: string): Promise<boolean>;

  async hasAnyOfRoles(accessToken: string, roles: readonly string[]): Promise<boolean> {
    const found = await Promise.all(roles.map((role) => this.hasRole(accessToken, role)));
    return found.includes(true);
  }

  async hasAllRoles(accessToken: string, roles: readonly string[]): Promise<boolean> {
    const found = await Promise.all(roles.map((role) => this.hasRole(accessToken, role)));
    return !found.includes(false);
  }
}
