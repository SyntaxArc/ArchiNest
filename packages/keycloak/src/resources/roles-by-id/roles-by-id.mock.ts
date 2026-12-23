import type { MockStore } from '../../mocks/mock-store.js';
import { matches, page } from '../../mocks/mock-store.js';
import type { KeycloakRole, RoleQuery } from '../roles/roles.types.js';
import type { ManagementPermission } from '../shared/management-permission.types.js';
import { RolesByIdPort } from './roles-by-id.port.js';

export class RolesByIdMock extends RolesByIdPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async get(roleId: string): Promise<KeycloakRole> {
    const role = this.store.requireRole(roleId);
    return { ...role, composite: this.memberIds(role).size > 0 };
  }

  async update(roleId: string, input: Partial<KeycloakRole>): Promise<void> {
    Object.assign(this.store.requireRole(roleId), input, { id: roleId, name: this.store.requireRole(roleId).name });
  }

  async delete(roleId: string): Promise<void> {
    const role = this.store.requireRole(roleId);
    this.store.removeRole(role);
  }

  async listComposites(roleId: string, query?: RoleQuery): Promise<KeycloakRole[]> {
    const roles = this.members(roleId).filter((role) => matches(role.name, query?.search, false));
    return page(roles, query?.first, query?.max);
  }

  async listRealmComposites(roleId: string): Promise<KeycloakRole[]> {
    return this.members(roleId).filter((role) => role.clientRole !== true);
  }

  async listClientComposites(roleId: string, clientUuid: string): Promise<KeycloakRole[]> {
    const known = new Set([...this.store.requireClient(clientUuid).roles.values()].map((role) => role.id));
    return this.members(roleId).filter((role) => known.has(role.id));
  }

  async addComposites(roleId: string, roles: KeycloakRole[]): Promise<void> {
    const key = this.store.compositeKey(this.store.requireRole(roleId));
    const members = this.store.role.composites.get(key) ?? new Set<string>();
    for (const role of roles) members.add(this.store.requireRole(role.id ?? role.name).id ?? role.name);
    this.store.role.composites.set(key, members);
  }

  async removeComposites(roleId: string, roles: KeycloakRole[]): Promise<void> {
    const members = this.memberIds(this.store.requireRole(roleId));
    for (const role of roles) members.delete(this.store.requireRole(role.id ?? role.name).id ?? role.name);
  }

  async getManagementPermissions(roleId: string): Promise<ManagementPermission> {
    this.store.requireRole(roleId);
    return this.store.role.permission(`role-id:${roleId}`);
  }

  async updateManagementPermissions(roleId: string, input: ManagementPermission): Promise<ManagementPermission> {
    this.store.requireRole(roleId);
    return this.store.role.setPermission(`role-id:${roleId}`, input);
  }

  private memberIds(role: KeycloakRole): Set<string> {
    return this.store.role.composites.get(this.store.compositeKey(role)) ?? new Set<string>();
  }

  private members(roleId: string): KeycloakRole[] {
    return [...this.memberIds(this.store.requireRole(roleId))]
      .flatMap((id) => this.store.findRole(id) ?? [])
      .map((role) => ({ ...role }));
  }
}
