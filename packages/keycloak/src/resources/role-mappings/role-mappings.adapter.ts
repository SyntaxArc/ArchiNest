import { adminList } from '../../internal/admin-requests.js';
import { resolveClientUuid } from '../../internal/client-directory.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { asArray, asRecord, segment } from '../../internal/payload.js';
import type { RolesPort } from '../roles/roles.port.js';
import type { KeycloakRole } from '../roles/roles.types.js';
import { RoleMappingsPort } from './role-mappings.port.js';
import type { RoleView, UserRoleMappings } from './role-mappings.types.js';

export class RoleMappingsAdapter extends RoleMappingsPort {
  constructor(
    private readonly connection: KeycloakConnection,
    private readonly roles: RolesPort,
  ) {
    super();
  }

  async getForUser(userId: string): Promise<UserRoleMappings> {
    return this.mappingsAt(`/users/${segment(userId)}/role-mappings`);
  }

  getForGroup(groupId: string): Promise<UserRoleMappings> {
    return this.mappingsAt(`/groups/${segment(groupId)}/role-mappings`);
  }

  listUserRealmRoles(userId: string, view: RoleView = 'assigned'): Promise<KeycloakRole[]> {
    return this.viewAt(`/users/${segment(userId)}/role-mappings/realm`, view);
  }

  async listUserClientRoles(userId: string, clientId: string, view: RoleView = 'assigned'): Promise<KeycloakRole[]> {
    const uuid = await resolveClientUuid(this.connection, clientId);
    return this.viewAt(`/users/${segment(userId)}/role-mappings/clients/${segment(uuid)}`, view);
  }

  listGroupRealmRoles(groupId: string, view: RoleView = 'assigned'): Promise<KeycloakRole[]> {
    return this.viewAt(`/groups/${segment(groupId)}/role-mappings/realm`, view);
  }

  async listGroupClientRoles(groupId: string, clientId: string, view: RoleView = 'assigned'): Promise<KeycloakRole[]> {
    const uuid = await resolveClientUuid(this.connection, clientId);
    return this.viewAt(`/groups/${segment(groupId)}/role-mappings/clients/${segment(uuid)}`, view);
  }

  async assignGroupClientRoles(groupId: string, clientId: string, roles: readonly string[]): Promise<void> {
    const uuid = await resolveClientUuid(this.connection, clientId);
    const json = await this.clientRoleRepresentations(clientId, roles);
    await this.connection.admin('POST', `/groups/${segment(groupId)}/role-mappings/clients/${segment(uuid)}`, { json });
  }

  async unassignGroupClientRoles(groupId: string, clientId: string, roles: readonly string[]): Promise<void> {
    const uuid = await resolveClientUuid(this.connection, clientId);
    const json = await this.clientRoleRepresentations(clientId, roles);
    await this.connection.admin('DELETE', `/groups/${segment(groupId)}/role-mappings/clients/${segment(uuid)}`, { json });
  }

  private viewAt(path: string, view: RoleView): Promise<KeycloakRole[]> {
    return adminList(this.connection, view === 'assigned' ? path : `${path}/${view}`);
  }

  private async mappingsAt(path: string): Promise<UserRoleMappings> {
    const response = await this.connection.admin('GET', path);
    const body = asRecord(response.data);
    const realmRoles = asArray<KeycloakRole>(body['realmMappings']).map((role) => role.name);
    const clientRoles: Record<string, string[]> = {};
    for (const [clientId, entry] of Object.entries(asRecord(body['clientMappings']))) {
      clientRoles[clientId] = asArray<KeycloakRole>(asRecord(entry)['mappings']).map((role) => role.name);
    }
    return { realmRoles, clientRoles };
  }

  async assignRealmRoles(userId: string, roles: readonly string[]): Promise<void> {
    const json = await this.realmRoleRepresentations(roles);
    await this.connection.admin('POST', `/users/${segment(userId)}/role-mappings/realm`, { json });
  }

  async unassignRealmRoles(userId: string, roles: readonly string[]): Promise<void> {
    const json = await this.realmRoleRepresentations(roles);
    await this.connection.admin('DELETE', `/users/${segment(userId)}/role-mappings/realm`, { json });
  }

  async assignClientRoles(userId: string, clientId: string, roles: readonly string[]): Promise<void> {
    const uuid = await resolveClientUuid(this.connection, clientId);
    const json = await this.clientRoleRepresentations(clientId, roles);
    await this.connection.admin('POST', `/users/${segment(userId)}/role-mappings/clients/${segment(uuid)}`, { json });
  }

  async unassignClientRoles(userId: string, clientId: string, roles: readonly string[]): Promise<void> {
    const uuid = await resolveClientUuid(this.connection, clientId);
    const json = await this.clientRoleRepresentations(clientId, roles);
    await this.connection.admin('DELETE', `/users/${segment(userId)}/role-mappings/clients/${segment(uuid)}`, { json });
  }

  async assignGroupRealmRoles(groupId: string, roles: readonly string[]): Promise<void> {
    const json = await this.realmRoleRepresentations(roles);
    await this.connection.admin('POST', `/groups/${segment(groupId)}/role-mappings/realm`, { json });
  }

  async unassignGroupRealmRoles(groupId: string, roles: readonly string[]): Promise<void> {
    const json = await this.realmRoleRepresentations(roles);
    await this.connection.admin('DELETE', `/groups/${segment(groupId)}/role-mappings/realm`, { json });
  }

  private realmRoleRepresentations(names: readonly string[]): Promise<KeycloakRole[]> {
    return Promise.all(names.map((name) => this.roles.getRealm(name)));
  }

  private async clientRoleRepresentations(clientId: string, names: readonly string[]): Promise<KeycloakRole[]> {
    const uuid = await resolveClientUuid(this.connection, clientId);
    return Promise.all(
      names.map(async (name) => {
        const response = await this.connection.admin('GET', `/clients/${segment(uuid)}/roles/${segment(name)}`);
        return response.data as KeycloakRole;
      }),
    );
  }
}
