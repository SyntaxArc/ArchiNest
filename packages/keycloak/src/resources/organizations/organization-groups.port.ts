import type { KeycloakRole } from '../roles/roles.types.js';
import type { KeycloakUser } from '../users/users.types.js';
import type { KeycloakOrganizationGroup, KeycloakRoleMappings, OrganizationGroupInput } from './organizations.types.js';

export abstract class OrganizationGroupsPort {
  abstract list(organizationId: string, query?: object): Promise<KeycloakOrganizationGroup[]>;
  abstract get(organizationId: string, groupId: string): Promise<KeycloakOrganizationGroup>;
  abstract getByPath(organizationId: string, path: string): Promise<KeycloakOrganizationGroup>;
  abstract create(organizationId: string, input: OrganizationGroupInput): Promise<string>;
  abstract update(organizationId: string, groupId: string, input: OrganizationGroupInput): Promise<void>;
  abstract delete(organizationId: string, groupId: string): Promise<void>;
  abstract listChildren(organizationId: string, groupId: string, query?: object): Promise<KeycloakOrganizationGroup[]>;
  abstract createSubgroup(organizationId: string, groupId: string, input: OrganizationGroupInput): Promise<string>;
  abstract listMembers(organizationId: string, groupId: string, query?: object): Promise<KeycloakUser[]>;
  abstract addUser(organizationId: string, groupId: string, userId: string): Promise<void>;
  abstract removeUser(organizationId: string, groupId: string, userId: string): Promise<void>;
  abstract listForMember(organizationId: string, userId: string, query?: object): Promise<KeycloakOrganizationGroup[]>;
  abstract listForIdentityProvider(organizationId: string, alias: string, query?: object): Promise<KeycloakOrganizationGroup[]>;

  abstract getRoleMappings(organizationId: string, groupId: string): Promise<KeycloakRoleMappings>;
  abstract listRealmRoles(organizationId: string, groupId: string): Promise<KeycloakRole[]>;
  abstract listAvailableRealmRoles(organizationId: string, groupId: string): Promise<KeycloakRole[]>;
  abstract listCompositeRealmRoles(organizationId: string, groupId: string): Promise<KeycloakRole[]>;
  abstract assignRealmRoles(organizationId: string, groupId: string, roles: KeycloakRole[]): Promise<void>;
  abstract unassignRealmRoles(organizationId: string, groupId: string, roles: KeycloakRole[]): Promise<void>;
  abstract listClientRoles(organizationId: string, groupId: string, clientUuid: string): Promise<KeycloakRole[]>;
  abstract listAvailableClientRoles(organizationId: string, groupId: string, clientUuid: string): Promise<KeycloakRole[]>;
  abstract listCompositeClientRoles(organizationId: string, groupId: string, clientUuid: string): Promise<KeycloakRole[]>;
  abstract assignClientRoles(organizationId: string, groupId: string, clientUuid: string, roles: KeycloakRole[]): Promise<void>;
  abstract unassignClientRoles(organizationId: string, groupId: string, clientUuid: string, roles: KeycloakRole[]): Promise<void>;
}
