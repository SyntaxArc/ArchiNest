import type { ManagementPermission } from '../shared/management-permission.types.js';
import type { KeycloakUser } from '../users/users.types.js';
import type {
  CreateGroupInput,
  GroupSearchQuery,
  KeycloakGroup,
  UpdateGroupInput,
  UserGroupsQuery,
} from './groups.types.js';

export abstract class GroupsPort {
  abstract list(query?: GroupSearchQuery, fullHierarchy?: boolean): Promise<KeycloakGroup[]>;
  abstract get(groupId: string, fullHierarchy?: boolean): Promise<KeycloakGroup>;
  abstract create(group: string | CreateGroupInput, parentId?: string, skipExists?: boolean): Promise<string>;
  abstract update(groupId: string, input: UpdateGroupInput): Promise<void>;
  abstract delete(groupId: string): Promise<void>;
  abstract listMembers(groupId: string, first?: number, max?: number): Promise<KeycloakUser[]>;
  abstract addUser(userId: string, groupId: string): Promise<void>;
  abstract removeUser(userId: string, groupId: string): Promise<void>;
  abstract listForUser(userId: string, query?: UserGroupsQuery): Promise<KeycloakGroup[]>;
  abstract getByPath(path: string): Promise<KeycloakGroup>;
  abstract listChildren(groupId: string, query?: GroupSearchQuery, fullHierarchy?: boolean): Promise<KeycloakGroup[]>;
  abstract count(query?: GroupSearchQuery): Promise<number>;
  abstract getManagementPermissions(groupId: string): Promise<ManagementPermission>;
  abstract updateManagementPermissions(groupId: string, input: ManagementPermission): Promise<ManagementPermission>;

  findSubgroup(group: KeycloakGroup, path: string): KeycloakGroup | undefined {
    for (const child of group.subGroups ?? []) {
      if (child.path === path) return child;
      const found = this.findSubgroup(child, path);
      if (found !== undefined) return found;
    }
    return undefined;
  }
}
