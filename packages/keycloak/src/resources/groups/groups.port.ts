import type { ManagementPermission } from '../shared/management-permission.types.js';
import type { KeycloakUser } from '../users/users.types.js';
import type { GroupSearchQuery, KeycloakGroup, UpdateGroupInput } from './groups.types.js';

export abstract class GroupsPort {
  abstract list(query?: GroupSearchQuery): Promise<KeycloakGroup[]>;
  abstract get(groupId: string): Promise<KeycloakGroup>;
  abstract create(name: string, parentId?: string): Promise<string>;
  abstract update(groupId: string, input: UpdateGroupInput): Promise<void>;
  abstract delete(groupId: string): Promise<void>;
  abstract listMembers(groupId: string, first?: number, max?: number): Promise<KeycloakUser[]>;
  abstract addUser(userId: string, groupId: string): Promise<void>;
  abstract removeUser(userId: string, groupId: string): Promise<void>;
  abstract listForUser(userId: string): Promise<KeycloakGroup[]>;
  abstract getByPath(path: string): Promise<KeycloakGroup>;
  abstract listChildren(groupId: string, query?: GroupSearchQuery): Promise<KeycloakGroup[]>;
  abstract count(query?: GroupSearchQuery): Promise<number>;
  abstract getManagementPermissions(groupId: string): Promise<ManagementPermission>;
  abstract updateManagementPermissions(groupId: string, input: ManagementPermission): Promise<ManagementPermission>;
}
