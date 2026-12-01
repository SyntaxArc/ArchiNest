import { randomUUID } from 'node:crypto';
import { KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import { matches } from '../../mocks/mock-store.js';
import type { MockStore } from '../../mocks/mock-store.js';
import { RolesPort } from './roles.port.js';
import type { KeycloakRole } from './roles.types.js';

export class RolesMock extends RolesPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async listRealm(search?: string): Promise<KeycloakRole[]> {
    return [...this.store.realmRoles.values()].filter((role) => matches(role.name, search, false)).map((role) => ({ ...role }));
  }

  async getRealm(name: string): Promise<KeycloakRole> {
    return { ...this.store.requireRealmRole(name) };
  }

  async createRealm(role: KeycloakRole): Promise<void> {
    if (this.store.realmRoles.has(role.name)) throw new KeycloakResourceExistsError({ role: role.name });
    this.store.realmRoles.set(role.name, { ...role, id: randomUUID(), clientRole: false });
  }

  async deleteRealm(name: string): Promise<void> {
    this.store.requireRealmRole(name);
    this.store.realmRoles.delete(name);
    for (const user of this.store.users.values()) user.realmRoles.delete(name);
    for (const group of this.store.groups.values()) group.realmRoles.delete(name);
  }

  async listClient(clientId: string): Promise<KeycloakRole[]> {
    return [...this.store.clientByClientId(clientId).roles.values()].map((role) => ({ ...role }));
  }

  async createClient(clientId: string, role: KeycloakRole): Promise<void> {
    const client = this.store.clientByClientId(clientId);
    if (client.roles.has(role.name)) throw new KeycloakResourceExistsError({ role: role.name });
    client.roles.set(role.name, { ...role, id: randomUUID(), clientRole: true });
  }

  async deleteClient(clientId: string, name: string): Promise<void> {
    const client = this.store.clientByClientId(clientId);
    if (!client.roles.delete(name)) throw new KeycloakResourceNotFoundError({ role: name });
    for (const user of this.store.users.values()) user.clientRoles.get(clientId)?.delete(name);
  }
}
