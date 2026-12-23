import { randomUUID } from 'node:crypto';
import { KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import { matches, page } from '../../mocks/mock-store.js';
import type { MockStore } from '../../mocks/mock-store.js';
import type { ManagementPermission } from '../shared/management-permission.types.js';
import type { KeycloakUser } from '../users/users.types.js';
import { GroupsPort } from './groups.port.js';
import type { GroupSearchQuery, KeycloakGroup, UpdateGroupInput } from './groups.types.js';

export class GroupsMock extends GroupsPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async list(query?: GroupSearchQuery): Promise<KeycloakGroup[]> {
    const groups = [...this.store.groups.values()]
      .filter((group) => group.parentId === undefined && matches(group.name, query?.search, query?.exact ?? false))
      .map((group) => this.store.toGroup(group));
    return page(groups, query?.first, query?.max);
  }

  async get(groupId: string): Promise<KeycloakGroup> {
    return this.store.toGroup(this.store.requireGroup(groupId));
  }

  async create(name: string, parentId?: string): Promise<string> {
    const parent = parentId === undefined ? undefined : this.store.requireGroup(parentId);
    const path = `${parent?.path ?? ''}/${name}`;
    if ([...this.store.groups.values()].some((group) => group.path === path)) throw new KeycloakResourceExistsError({ name });
    const id = randomUUID();
    this.store.groups.set(id, { id, name, path, parentId, attributes: {}, realmRoles: new Set(), clientRoles: new Map() });
    this.store.realmState.recordAdminEvent('CREATE', 'GROUP', `groups/${id}`);
    return id;
  }

  async update(groupId: string, input: UpdateGroupInput): Promise<void> {
    const group = this.store.requireGroup(groupId);
    if (input.name !== undefined) {
      group.path = `${group.path.slice(0, group.path.lastIndexOf('/'))}/${input.name}`;
      group.name = input.name;
    }
    if (input.attributes !== undefined) group.attributes = input.attributes;
  }

  async delete(groupId: string): Promise<void> {
    this.store.requireGroup(groupId);
    const doomed = new Set<string>([groupId]);
    for (const group of this.store.groups.values()) {
      if (group.parentId !== undefined && doomed.has(group.parentId)) doomed.add(group.id);
    }
    for (const id of doomed) {
      this.store.groups.delete(id);
      for (const user of this.store.users.values()) user.groups.delete(id);
    }
  }

  async listMembers(groupId: string, first?: number, max?: number): Promise<KeycloakUser[]> {
    this.store.requireGroup(groupId);
    return page(
      [...this.store.users.values()].filter((user) => user.groups.has(groupId)).map((user) => ({ ...user.representation })),
      first,
      max,
    );
  }

  async addUser(userId: string, groupId: string): Promise<void> {
    const user = this.store.requireUser(userId);
    this.store.requireGroup(groupId);
    user.groups.add(groupId);
  }

  async removeUser(userId: string, groupId: string): Promise<void> {
    const user = this.store.requireUser(userId);
    this.store.requireGroup(groupId);
    user.groups.delete(groupId);
  }

  async listForUser(userId: string): Promise<KeycloakGroup[]> {
    const user = this.store.requireUser(userId);
    return [...user.groups].map((id) => this.store.toGroup(this.store.requireGroup(id)));
  }

  async getByPath(path: string): Promise<KeycloakGroup> {
    const wanted = `/${path.replace(/^\/+/, '')}`;
    const group = [...this.store.groups.values()].find((candidate) => candidate.path === wanted);
    if (group === undefined) throw new KeycloakResourceNotFoundError({ path });
    return this.store.toGroup(group);
  }

  async listChildren(groupId: string, query?: GroupSearchQuery): Promise<KeycloakGroup[]> {
    this.store.requireGroup(groupId);
    const children = [...this.store.groups.values()]
      .filter((group) => group.parentId === groupId && matches(group.name, query?.search, query?.exact ?? false))
      .map((group) => this.store.toGroup(group));
    return page(children, query?.first, query?.max);
  }

  async count(query?: GroupSearchQuery): Promise<number> {
    return [...this.store.groups.values()].filter((group) => matches(group.name, query?.search, query?.exact ?? false))
      .length;
  }

  async getManagementPermissions(groupId: string): Promise<ManagementPermission> {
    this.store.requireGroup(groupId);
    return this.store.role.permission(`group:${groupId}`);
  }

  async updateManagementPermissions(groupId: string, input: ManagementPermission): Promise<ManagementPermission> {
    this.store.requireGroup(groupId);
    return this.store.role.setPermission(`group:${groupId}`, input);
  }
}
