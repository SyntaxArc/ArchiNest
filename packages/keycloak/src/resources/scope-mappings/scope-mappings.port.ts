import type { RoleView } from '../role-mappings/role-mappings.types.js';
import type { KeycloakRole } from '../roles/roles.types.js';
import type { MapperOwner } from '../protocol-mappers/protocol-mappers.types.js';
import type { KeycloakRoleMappings } from '../organizations/organizations.types.js';

export abstract class ScopeMappingsPort {
  abstract get(owner: MapperOwner, ownerId: string): Promise<KeycloakRoleMappings>;
  abstract listRealmRoles(owner: MapperOwner, ownerId: string, view?: RoleView): Promise<KeycloakRole[]>;
  abstract addRealmRoles(owner: MapperOwner, ownerId: string, roles: KeycloakRole[]): Promise<void>;
  abstract removeRealmRoles(owner: MapperOwner, ownerId: string, roles: KeycloakRole[]): Promise<void>;
  abstract listClientRoles(
    owner: MapperOwner,
    ownerId: string,
    roleClientUuid: string,
    view?: RoleView,
  ): Promise<KeycloakRole[]>;
  abstract addClientRoles(
    owner: MapperOwner,
    ownerId: string,
    roleClientUuid: string,
    roles: KeycloakRole[],
  ): Promise<void>;
  abstract removeClientRoles(
    owner: MapperOwner,
    ownerId: string,
    roleClientUuid: string,
    roles: KeycloakRole[],
  ): Promise<void>;
}
