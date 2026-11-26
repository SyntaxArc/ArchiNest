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
}
