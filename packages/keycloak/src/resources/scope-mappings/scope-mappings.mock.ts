import { KeycloakResourceNotFoundError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import type { MockScopeMappings } from '../../mocks/stores/scope-state.js';
import type { KeycloakRoleMappings } from '../organizations/organizations.types.js';
import type { MapperOwner } from '../protocol-mappers/protocol-mappers.types.js';
import type { RoleView } from '../role-mappings/role-mappings.types.js';
import type { KeycloakRole } from '../roles/roles.types.js';
import { ScopeMappingsPort } from './scope-mappings.port.js';

export class ScopeMappingsMock extends ScopeMappingsPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async get(owner: MapperOwner, ownerId: string): Promise<KeycloakRoleMappings> {
    const mappings = this.of(owner, ownerId);
    const clientMappings = Object.fromEntries(
      [...mappings.clientRoles]
        .filter(([, names]) => names.size > 0)
        .map(([uuid, names]) => {
          const { clientId } = this.store.requireClient(uuid).representation;
          return [clientId, { id: uuid, client: clientId, mappings: this.pick(uuid, names) }];
        }),
    );
    return { realmMappings: await this.listRealmRoles(owner, ownerId), clientMappings };
  }

  async listRealmRoles(owner: MapperOwner, ownerId: string, view: RoleView = 'assigned'): Promise<KeycloakRole[]> {
    return this.view([...this.store.realmRoles.values()], this.of(owner, ownerId).realmRoles, view);
  }

  async addRealmRoles(owner: MapperOwner, ownerId: string, roles: KeycloakRole[]): Promise<void> {
    const mappings = this.of(owner, ownerId);
    for (const role of roles) mappings.realmRoles.add(this.store.requireRealmRole(role.name).name);
  }

  async removeRealmRoles(owner: MapperOwner, ownerId: string, roles: KeycloakRole[]): Promise<void> {
    const mappings = this.of(owner, ownerId);
    for (const role of roles) mappings.realmRoles.delete(role.name);
  }

  async listClientRoles(
    owner: MapperOwner,
    ownerId: string,
    roleClientUuid: string,
    view: RoleView = 'assigned',
  ): Promise<KeycloakRole[]> {
    const assigned = this.of(owner, ownerId).clientRoles.get(roleClientUuid) ?? new Set<string>();
    return this.view([...this.store.requireClient(roleClientUuid).roles.values()], assigned, view);
  }

  async addClientRoles(owner: MapperOwner, ownerId: string, roleClientUuid: string, roles: KeycloakRole[]): Promise<void> {
    const mappings = this.of(owner, ownerId);
    const known = this.store.requireClient(roleClientUuid).roles;
    const assigned = mappings.clientRoles.get(roleClientUuid) ?? new Set<string>();
    for (const role of roles) {
      if (!known.has(role.name)) throw new KeycloakResourceNotFoundError({ role: role.name });
      assigned.add(role.name);
    }
    mappings.clientRoles.set(roleClientUuid, assigned);
  }

  async removeClientRoles(
    owner: MapperOwner,
    ownerId: string,
    roleClientUuid: string,
    roles: KeycloakRole[],
  ): Promise<void> {
    const assigned = this.of(owner, ownerId).clientRoles.get(roleClientUuid);
    for (const role of roles) assigned?.delete(role.name);
  }

  private of(owner: MapperOwner, ownerId: string): MockScopeMappings {
    if (owner === 'client') this.store.requireClient(ownerId);
    else if (!this.store.scope.scopes.has(ownerId)) throw new KeycloakResourceNotFoundError({ scopeId: ownerId });
    return this.store.scope.mappingsOf(`${owner === 'client' ? 'client' : 'scope'}:${ownerId}`);
  }

  private pick(uuid: string, names: ReadonlySet<string>): KeycloakRole[] {
    const known = this.store.requireClient(uuid).roles;
    return [...names].flatMap((name) => known.get(name) ?? []);
  }

  private view(all: KeycloakRole[], assigned: ReadonlySet<string>, view: RoleView): KeycloakRole[] {
    return all.filter((role) => assigned.has(role.name) !== (view === 'available')).map((role) => ({ ...role }));
  }
}
