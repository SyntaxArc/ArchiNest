import { adminGet, adminList } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { segment } from '../../internal/payload.js';
import type { KeycloakRoleMappings } from '../organizations/organizations.types.js';
import type { MapperOwner } from '../protocol-mappers/protocol-mappers.types.js';
import type { RoleView } from '../role-mappings/role-mappings.types.js';
import type { KeycloakRole } from '../roles/roles.types.js';
import { ScopeMappingsPort } from './scope-mappings.port.js';

function at(owner: MapperOwner, ownerId: string): string {
  const root = owner === 'client' ? 'clients' : 'client-scopes';
  return `/${root}/${segment(ownerId)}/scope-mappings`;
}

function suffix(view: RoleView): string {
  return view === 'assigned' ? '' : `/${view}`;
}

export class ScopeMappingsAdapter extends ScopeMappingsPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  get(owner: MapperOwner, ownerId: string): Promise<KeycloakRoleMappings> {
    return adminGet(this.connection, at(owner, ownerId));
  }

  listRealmRoles(owner: MapperOwner, ownerId: string, view: RoleView = 'assigned'): Promise<KeycloakRole[]> {
    return adminList(this.connection, `${at(owner, ownerId)}/realm${suffix(view)}`);
  }

  async addRealmRoles(owner: MapperOwner, ownerId: string, roles: KeycloakRole[]): Promise<void> {
    await this.connection.admin('POST', `${at(owner, ownerId)}/realm`, { json: roles });
  }

  async removeRealmRoles(owner: MapperOwner, ownerId: string, roles: KeycloakRole[]): Promise<void> {
    await this.connection.admin('DELETE', `${at(owner, ownerId)}/realm`, { json: roles });
  }

  listClientRoles(
    owner: MapperOwner,
    ownerId: string,
    roleClientUuid: string,
    view: RoleView = 'assigned',
  ): Promise<KeycloakRole[]> {
    return adminList(this.connection, `${at(owner, ownerId)}/clients/${segment(roleClientUuid)}${suffix(view)}`);
  }

  async addClientRoles(owner: MapperOwner, ownerId: string, roleClientUuid: string, roles: KeycloakRole[]): Promise<void> {
    await this.connection.admin('POST', `${at(owner, ownerId)}/clients/${segment(roleClientUuid)}`, { json: roles });
  }

  async removeClientRoles(
    owner: MapperOwner,
    ownerId: string,
    roleClientUuid: string,
    roles: KeycloakRole[],
  ): Promise<void> {
    await this.connection.admin('DELETE', `${at(owner, ownerId)}/clients/${segment(roleClientUuid)}`, { json: roles });
  }
}
