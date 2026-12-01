import { KeycloakResourceNotFoundError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import { RoleMappingsPort } from './role-mappings.port.js';
import type { UserRoleMappings } from './role-mappings.types.js';

export class RoleMappingsMock extends RoleMappingsPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async getForUser(userId: string): Promise<UserRoleMappings> {
    const user = this.store.requireUser(userId);
    return {
      realmRoles: [...user.realmRoles],
      clientRoles: Object.fromEntries(
        [...user.clientRoles].filter(([, roles]) => roles.size > 0).map(([client, roles]) => [client, [...roles]]),
      ),
    };
  }

  async assignRealmRoles(userId: string, roles: readonly string[]): Promise<void> {
    const user = this.store.requireUser(userId);
    this.requireRealmRoles(roles);
    for (const role of roles) user.realmRoles.add(role);
  }

  async unassignRealmRoles(userId: string, roles: readonly string[]): Promise<void> {
    const user = this.store.requireUser(userId);
    this.requireRealmRoles(roles);
    for (const role of roles) user.realmRoles.delete(role);
  }

  async assignClientRoles(userId: string, clientId: string, roles: readonly string[]): Promise<void> {
    const user = this.store.requireUser(userId);
    this.requireClientRoles(clientId, roles);
    const assigned = user.clientRoles.get(clientId) ?? new Set<string>();
    for (const role of roles) assigned.add(role);
    user.clientRoles.set(clientId, assigned);
  }

  async unassignClientRoles(userId: string, clientId: string, roles: readonly string[]): Promise<void> {
    const user = this.store.requireUser(userId);
    this.requireClientRoles(clientId, roles);
    for (const role of roles) user.clientRoles.get(clientId)?.delete(role);
  }

  async assignGroupRealmRoles(groupId: string, roles: readonly string[]): Promise<void> {
    const group = this.store.requireGroup(groupId);
    this.requireRealmRoles(roles);
    for (const role of roles) group.realmRoles.add(role);
  }

  async unassignGroupRealmRoles(groupId: string, roles: readonly string[]): Promise<void> {
    const group = this.store.requireGroup(groupId);
    this.requireRealmRoles(roles);
    for (const role of roles) group.realmRoles.delete(role);
  }

  private requireRealmRoles(roles: readonly string[]): void {
    for (const role of roles) this.store.requireRealmRole(role);
  }

  private requireClientRoles(clientId: string, roles: readonly string[]): void {
    const client = this.store.clientByClientId(clientId);
    for (const role of roles) {
      if (!client.roles.has(role)) throw new KeycloakResourceNotFoundError({ role });
    }
  }
}
