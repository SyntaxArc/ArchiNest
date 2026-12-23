import { adminGet, adminList } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { createdId, segment } from '../../internal/payload.js';
import type { KeycloakRole } from '../roles/roles.types.js';
import type { KeycloakUser } from '../users/users.types.js';
import { OrganizationGroupsPort } from './organization-groups.port.js';
import type { KeycloakOrganizationGroup, KeycloakRoleMappings, OrganizationGroupInput } from './organizations.types.js';

function groupsAt(organizationId: string): string {
  return `/organizations/${segment(organizationId)}/groups`;
}

function at(organizationId: string, groupId: string): string {
  return `${groupsAt(organizationId)}/${segment(groupId)}`;
}

export class OrganizationGroupsAdapter extends OrganizationGroupsPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  list(organizationId: string, query?: object): Promise<KeycloakOrganizationGroup[]> {
    return adminList(this.connection, groupsAt(organizationId), query);
  }

  get(organizationId: string, groupId: string): Promise<KeycloakOrganizationGroup> {
    return adminGet(this.connection, at(organizationId, groupId));
  }

  getByPath(organizationId: string, path: string): Promise<KeycloakOrganizationGroup> {
    const encoded = path.replace(/^\/+/, '').split('/').map(segment).join('/');
    return adminGet(this.connection, `${groupsAt(organizationId)}/group-by-path/${encoded}`);
  }

  create(organizationId: string, input: OrganizationGroupInput): Promise<string> {
    return this.createAt(groupsAt(organizationId), input, async () => {
      return (await this.getByPath(organizationId, `/${input.name ?? ''}`)).id;
    });
  }

  async update(organizationId: string, groupId: string, input: OrganizationGroupInput): Promise<void> {
    const current = await this.get(organizationId, groupId);
    await this.connection.admin('PUT', at(organizationId, groupId), { json: { ...current, ...input } });
  }

  async delete(organizationId: string, groupId: string): Promise<void> {
    await this.connection.admin('DELETE', at(organizationId, groupId));
  }

  listChildren(organizationId: string, groupId: string, query?: object): Promise<KeycloakOrganizationGroup[]> {
    return adminList(this.connection, `${at(organizationId, groupId)}/children`, query);
  }

  createSubgroup(organizationId: string, groupId: string, input: OrganizationGroupInput): Promise<string> {
    return this.createAt(`${at(organizationId, groupId)}/children`, input, async () => {
      const children = await this.listChildren(organizationId, groupId);
      return children.find((child) => child.name === input.name)?.id;
    });
  }

  listMembers(organizationId: string, groupId: string, query?: object): Promise<KeycloakUser[]> {
    return adminList(this.connection, `${at(organizationId, groupId)}/members`, query);
  }

  async addUser(organizationId: string, groupId: string, userId: string): Promise<void> {
    await this.connection.admin('PUT', `${at(organizationId, groupId)}/members/${segment(userId)}`);
  }

  async removeUser(organizationId: string, groupId: string, userId: string): Promise<void> {
    await this.connection.admin('DELETE', `${at(organizationId, groupId)}/members/${segment(userId)}`);
  }

  listForMember(organizationId: string, userId: string, query?: object): Promise<KeycloakOrganizationGroup[]> {
    const path = `/organizations/${segment(organizationId)}/members/${segment(userId)}/groups`;
    return adminList(this.connection, path, query);
  }

  listForIdentityProvider(organizationId: string, alias: string, query?: object): Promise<KeycloakOrganizationGroup[]> {
    const path = `/organizations/${segment(organizationId)}/identity-providers/${segment(alias)}/groups`;
    return adminList(this.connection, path, query);
  }

  getRoleMappings(organizationId: string, groupId: string): Promise<KeycloakRoleMappings> {
    return adminGet(this.connection, `${at(organizationId, groupId)}/role-mappings`);
  }

  listRealmRoles(organizationId: string, groupId: string): Promise<KeycloakRole[]> {
    return adminList(this.connection, `${at(organizationId, groupId)}/role-mappings/realm`);
  }

  listAvailableRealmRoles(organizationId: string, groupId: string): Promise<KeycloakRole[]> {
    return adminList(this.connection, `${at(organizationId, groupId)}/role-mappings/realm/available`);
  }

  listCompositeRealmRoles(organizationId: string, groupId: string): Promise<KeycloakRole[]> {
    return adminList(this.connection, `${at(organizationId, groupId)}/role-mappings/realm/composite`);
  }

  async assignRealmRoles(organizationId: string, groupId: string, roles: KeycloakRole[]): Promise<void> {
    await this.connection.admin('POST', `${at(organizationId, groupId)}/role-mappings/realm`, { json: roles });
  }

  async unassignRealmRoles(organizationId: string, groupId: string, roles: KeycloakRole[]): Promise<void> {
    await this.connection.admin('DELETE', `${at(organizationId, groupId)}/role-mappings/realm`, { json: roles });
  }

  listClientRoles(organizationId: string, groupId: string, clientUuid: string): Promise<KeycloakRole[]> {
    return adminList(this.connection, this.clientRolesAt(organizationId, groupId, clientUuid));
  }

  listAvailableClientRoles(organizationId: string, groupId: string, clientUuid: string): Promise<KeycloakRole[]> {
    return adminList(this.connection, `${this.clientRolesAt(organizationId, groupId, clientUuid)}/available`);
  }

  listCompositeClientRoles(organizationId: string, groupId: string, clientUuid: string): Promise<KeycloakRole[]> {
    return adminList(this.connection, `${this.clientRolesAt(organizationId, groupId, clientUuid)}/composite`);
  }

  async assignClientRoles(
    organizationId: string,
    groupId: string,
    clientUuid: string,
    roles: KeycloakRole[],
  ): Promise<void> {
    await this.connection.admin('POST', this.clientRolesAt(organizationId, groupId, clientUuid), { json: roles });
  }

  async unassignClientRoles(
    organizationId: string,
    groupId: string,
    clientUuid: string,
    roles: KeycloakRole[],
  ): Promise<void> {
    await this.connection.admin('DELETE', this.clientRolesAt(organizationId, groupId, clientUuid), { json: roles });
  }

  private clientRolesAt(organizationId: string, groupId: string, clientUuid: string): string {
    return `${at(organizationId, groupId)}/role-mappings/clients/${segment(clientUuid)}`;
  }

  private async createAt(
    path: string,
    input: OrganizationGroupInput,
    lookup: () => Promise<string | undefined>,
  ): Promise<string> {
    const response = await this.connection.admin('POST', path, { json: input, creating: true });
    return response.headers['location'] === undefined ? ((await lookup()) ?? '') : createdId(response);
  }
}
