import { KeycloakResourceNotFoundError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import type { KeycloakRole } from '../roles/roles.types.js';
import { RoleMappingsPort } from './role-mappings.port.js';
import type { RoleView, UserRoleMappings } from './role-mappings.types.js';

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

  async getForGroup(groupId: string): Promise<UserRoleMappings> {
    const group = this.store.requireGroup(groupId);
    return { realmRoles: [...group.realmRoles], clientRoles: this.names(group.clientRoles) };
  }

  async listUserRealmRoles(userId: string, view: RoleView = 'assigned'): Promise<KeycloakRole[]> {
    const user = this.store.requireUser(userId);
    const assigned = view === 'composite' ? this.store.effectiveRealmRoles(user) : user.realmRoles;
    return this.view([...this.store.realmRoles.values()], new Set(assigned), view);
  }

  async listUserClientRoles(userId: string, clientId: string, view: RoleView = 'assigned'): Promise<KeycloakRole[]> {
    const user = this.store.requireUser(userId);
    return this.view([...this.store.clientByClientId(clientId).roles.values()], user.clientRoles.get(clientId), view);
  }

  async listGroupRealmRoles(groupId: string, view: RoleView = 'assigned'): Promise<KeycloakRole[]> {
    const group = this.store.requireGroup(groupId);
    return this.view([...this.store.realmRoles.values()], group.realmRoles, view);
  }

  async listGroupClientRoles(groupId: string, clientId: string, view: RoleView = 'assigned'): Promise<KeycloakRole[]> {
    const group = this.store.requireGroup(groupId);
    return this.view([...this.store.clientByClientId(clientId).roles.values()], group.clientRoles.get(clientId), view);
  }

  async assignGroupClientRoles(groupId: string, clientId: string, roles: readonly string[]): Promise<void> {
    const group = this.store.requireGroup(groupId);
    this.requireClientRoles(clientId, roles);
    group.clientRoles.set(clientId, new Set([...(group.clientRoles.get(clientId) ?? []), ...roles]));
  }

  async unassignGroupClientRoles(groupId: string, clientId: string, roles: readonly string[]): Promise<void> {
    const group = this.store.requireGroup(groupId);
    this.requireClientRoles(clientId, roles);
    for (const role of roles) group.clientRoles.get(clientId)?.delete(role);
  }

  private view(all: KeycloakRole[], assigned: ReadonlySet<string> | undefined, view: RoleView): KeycloakRole[] {
    const held = assigned ?? new Set<string>();
    return all.filter((role) => held.has(role.name) !== (view === 'available')).map((role) => ({ ...role }));
  }

  private names(roles: Map<string, Set<string>>): Record<string, string[]> {
    return Object.fromEntries([...roles].filter(([, set]) => set.size > 0).map(([client, set]) => [client, [...set]]));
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
