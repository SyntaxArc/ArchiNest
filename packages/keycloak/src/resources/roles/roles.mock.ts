import { randomUUID } from 'node:crypto';
import { KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import { matches, page } from '../../mocks/mock-store.js';
import type { MockStore } from '../../mocks/mock-store.js';
import type { OidcPort } from '../../protocols/oidc/oidc.port.js';
import type { KeycloakGroup } from '../groups/groups.types.js';
import type { ManagementPermission } from '../shared/management-permission.types.js';
import type { KeycloakUser } from '../users/users.types.js';
import { RolesPort } from './roles.port.js';
import type { KeycloakRole, RoleQuery } from './roles.types.js';

export class RolesMock extends RolesPort {
  constructor(
    private readonly store: MockStore,
    private readonly oidc: OidcPort,
  ) {
    super();
  }

  async listRealm(search?: string): Promise<KeycloakRole[]> {
    return [...this.store.realmRoles.values()].filter((role) => matches(role.name, search, false)).map((role) => ({ ...role }));
  }

  async listRealmFiltered(query: RoleQuery): Promise<KeycloakRole[]> {
    return page(await this.listRealm(query.search), query.first, query.max);
  }

  async getRealm(name: string): Promise<KeycloakRole> {
    return { ...this.store.requireRealmRole(name) };
  }

  async createRealm(role: KeycloakRole, skipExists = true): Promise<void> {
    if (this.store.realmRoles.has(role.name)) {
      if (skipExists) return;
      throw new KeycloakResourceExistsError({ role: role.name });
    }
    this.store.realmRoles.set(role.name, { ...role, id: randomUUID(), clientRole: false });
  }

  async updateRealm(name: string, input: Partial<KeycloakRole>): Promise<void> {
    const role = { ...this.store.requireRealmRole(name), ...input, name };
    this.store.realmRoles.set(name, role);
  }

  async deleteRealm(name: string): Promise<void> {
    this.store.requireRealmRole(name);
    this.store.realmRoles.delete(name);
    for (const user of this.store.users.values()) user.realmRoles.delete(name);
    for (const group of this.store.groups.values()) group.realmRoles.delete(name);
  }

  async listClient(clientId: string, query?: RoleQuery): Promise<KeycloakRole[]> {
    const roles = [...this.store.clientByClientId(clientId).roles.values()]
      .filter((role) => matches(role.name, query?.search, false))
      .map((role) => ({ ...role }));
    return page(roles, query?.first, query?.max);
  }

  async getClient(clientId: string, name: string): Promise<KeycloakRole> {
    return { ...this.clientRole(clientId, name) };
  }

  async createClient(clientId: string, role: KeycloakRole, skipExists = true): Promise<void> {
    const client = this.store.clientByClientId(clientId);
    if (client.roles.has(role.name)) {
      if (skipExists) return;
      throw new KeycloakResourceExistsError({ role: role.name });
    }
    client.roles.set(role.name, { ...role, id: randomUUID(), clientRole: true });
  }

  async updateClient(clientId: string, name: string, input: Partial<KeycloakRole>): Promise<void> {
    const role = { ...this.clientRole(clientId, name), ...input, name };
    this.store.clientByClientId(clientId).roles.set(name, role);
  }

  async deleteClient(clientId: string, name: string): Promise<void> {
    this.clientRole(clientId, name);
    this.store.clientByClientId(clientId).roles.delete(name);
    for (const user of this.store.users.values()) user.clientRoles.get(clientId)?.delete(name);
  }

  async listUsersWithRealmRole(name: string, query?: RoleQuery): Promise<KeycloakUser[]> {
    this.store.requireRealmRole(name);
    const users = [...this.store.users.values()]
      .filter((user) => user.realmRoles.has(name))
      .map((user) => ({ ...user.representation }));
    return page(users, query?.first, query?.max);
  }

  async listGroupsWithRealmRole(name: string, query?: RoleQuery): Promise<KeycloakGroup[]> {
    this.store.requireRealmRole(name);
    const groups = [...this.store.groups.values()]
      .filter((group) => group.realmRoles.has(name))
      .map((group) => this.store.toGroup(group));
    return page(groups, query?.first, query?.max);
  }

  async listUsersWithClientRole(clientId: string, name: string, query?: RoleQuery): Promise<KeycloakUser[]> {
    this.clientRole(clientId, name);
    const users = [...this.store.users.values()]
      .filter((user) => user.clientRoles.get(clientId)?.has(name) === true)
      .map((user) => ({ ...user.representation }));
    return page(users, query?.first, query?.max);
  }

  async listGroupsWithClientRole(clientId: string, name: string, query?: RoleQuery): Promise<KeycloakGroup[]> {
    this.clientRole(clientId, name);
    const groups = [...this.store.groups.values()]
      .filter((group) => group.clientRoles.get(clientId)?.has(name) === true)
      .map((group) => this.store.toGroup(group));
    return page(groups, query?.first, query?.max);
  }

  async getRealmManagementPermissions(name: string): Promise<ManagementPermission> {
    this.store.requireRealmRole(name);
    return this.store.role.permission(`role:${name}`);
  }

  async updateRealmManagementPermissions(name: string, input: ManagementPermission): Promise<ManagementPermission> {
    this.store.requireRealmRole(name);
    return this.store.role.setPermission(`role:${name}`, input);
  }

  async getClientManagementPermissions(clientId: string, name: string): Promise<ManagementPermission> {
    this.clientRole(clientId, name);
    return this.store.role.permission(`role:${clientId}:${name}`);
  }

  async updateClientManagementPermissions(
    clientId: string,
    name: string,
    input: ManagementPermission,
  ): Promise<ManagementPermission> {
    this.clientRole(clientId, name);
    return this.store.role.setPermission(`role:${clientId}:${name}`, input);
  }

  async hasRole(accessToken: string, role: string): Promise<boolean> {
    try {
      const user = await this.oidc.verifyToken(accessToken);
      return user.hasRole(role) || user.hasClientRole(this.store.clientId, role);
    } catch {
      return false;
    }
  }

  private clientRole(clientId: string, name: string): KeycloakRole {
    const role = this.store.clientByClientId(clientId).roles.get(name);
    if (role === undefined) throw new KeycloakResourceNotFoundError({ role: name });
    return role;
  }
}
