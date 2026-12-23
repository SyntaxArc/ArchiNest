import type { KeycloakRole } from '../roles/roles.types.js';
import type { RoleView, UserRoleMappings } from './role-mappings.types.js';

export abstract class RoleMappingsPort {
  abstract getForUser(userId: string): Promise<UserRoleMappings>;
  abstract assignRealmRoles(userId: string, roles: readonly string[]): Promise<void>;
  abstract unassignRealmRoles(userId: string, roles: readonly string[]): Promise<void>;
  abstract assignClientRoles(userId: string, clientId: string, roles: readonly string[]): Promise<void>;
  abstract unassignClientRoles(userId: string, clientId: string, roles: readonly string[]): Promise<void>;
  abstract assignGroupRealmRoles(groupId: string, roles: readonly string[]): Promise<void>;
  abstract unassignGroupRealmRoles(groupId: string, roles: readonly string[]): Promise<void>;
  abstract getForGroup(groupId: string): Promise<UserRoleMappings>;
  abstract assignGroupClientRoles(groupId: string, clientId: string, roles: readonly string[]): Promise<void>;
  abstract unassignGroupClientRoles(groupId: string, clientId: string, roles: readonly string[]): Promise<void>;
  abstract listUserRealmRoles(userId: string, view?: RoleView): Promise<KeycloakRole[]>;
  abstract listUserClientRoles(userId: string, clientId: string, view?: RoleView): Promise<KeycloakRole[]>;
  abstract listGroupRealmRoles(groupId: string, view?: RoleView): Promise<KeycloakRole[]>;
  abstract listGroupClientRoles(groupId: string, clientId: string, view?: RoleView): Promise<KeycloakRole[]>;
}
