import type { UserRoleMappings } from './role-mappings.types.js';

export abstract class RoleMappingsPort {
  abstract getForUser(userId: string): Promise<UserRoleMappings>;
  abstract assignRealmRoles(userId: string, roles: readonly string[]): Promise<void>;
  abstract unassignRealmRoles(userId: string, roles: readonly string[]): Promise<void>;
  abstract assignClientRoles(userId: string, clientId: string, roles: readonly string[]): Promise<void>;
  abstract unassignClientRoles(userId: string, clientId: string, roles: readonly string[]): Promise<void>;
  abstract assignGroupRealmRoles(groupId: string, roles: readonly string[]): Promise<void>;
  abstract unassignGroupRealmRoles(groupId: string, roles: readonly string[]): Promise<void>;
}
