import { KeycloakResourceExistsError } from '@archinest/core';
import type { KeycloakConfigSection } from '@archinest/core';
import { adminGet, adminList } from '../../internal/admin-requests.js';
import { resolveClientUuid } from '../../internal/client-directory.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { asArray, asRecord, segment } from '../../internal/payload.js';
import type { OidcPort } from '../../protocols/oidc/oidc.port.js';
import type { KeycloakGroup } from '../groups/groups.types.js';
import type { ManagementPermission } from '../shared/management-permission.types.js';
import type { KeycloakUser } from '../users/users.types.js';
import { RolesPort } from './roles.port.js';
import type { KeycloakRole, RoleQuery } from './roles.types.js';

export class RolesAdapter extends RolesPort {
  constructor(
    private readonly connection: KeycloakConnection,
    private readonly oidc: OidcPort,
    private readonly config: KeycloakConfigSection,
  ) {
    super();
  }

  listRealm(search?: string): Promise<KeycloakRole[]> {
    return adminList(this.connection, '/roles', { search });
  }

  listRealmFiltered(query: RoleQuery): Promise<KeycloakRole[]> {
    return adminList(this.connection, '/roles', query);
  }

  getRealm(name: string): Promise<KeycloakRole> {
    return adminGet(this.connection, this.realmRole(name));
  }

  createRealm(role: KeycloakRole, skipExists = true): Promise<void> {
    return this.createRole('/roles', role, skipExists);
  }

  async updateRealm(name: string, input: Partial<KeycloakRole>): Promise<void> {
    const current = await this.getRealm(name);
    await this.connection.admin('PUT', this.realmRole(name), { json: { ...current, ...input } });
  }

  async deleteRealm(name: string): Promise<void> {
    await this.connection.admin('DELETE', this.realmRole(name));
  }

  async listClient(clientId: string, query?: RoleQuery): Promise<KeycloakRole[]> {
    return adminList(this.connection, await this.clientRoles(clientId), query);
  }

  async getClient(clientId: string, name: string): Promise<KeycloakRole> {
    return adminGet(this.connection, await this.clientRole(clientId, name));
  }

  async createClient(clientId: string, role: KeycloakRole, skipExists = true): Promise<void> {
    await this.createRole(await this.clientRoles(clientId), role, skipExists);
  }

  async updateClient(clientId: string, name: string, input: Partial<KeycloakRole>): Promise<void> {
    const current = await this.getClient(clientId, name);
    await this.connection.admin('PUT', await this.clientRole(clientId, name), { json: { ...current, ...input } });
  }

  async deleteClient(clientId: string, name: string): Promise<void> {
    await this.connection.admin('DELETE', await this.clientRole(clientId, name));
  }

  listUsersWithRealmRole(name: string, query?: RoleQuery): Promise<KeycloakUser[]> {
    return adminList(this.connection, `${this.realmRole(name)}/users`, query);
  }

  listGroupsWithRealmRole(name: string, query?: RoleQuery): Promise<KeycloakGroup[]> {
    return adminList(this.connection, `${this.realmRole(name)}/groups`, query);
  }

  async listUsersWithClientRole(clientId: string, name: string, query?: RoleQuery): Promise<KeycloakUser[]> {
    return adminList(this.connection, `${await this.clientRole(clientId, name)}/users`, query);
  }

  async listGroupsWithClientRole(clientId: string, name: string, query?: RoleQuery): Promise<KeycloakGroup[]> {
    return adminList(this.connection, `${await this.clientRole(clientId, name)}/groups`, query);
  }

  getRealmManagementPermissions(name: string): Promise<ManagementPermission> {
    return adminGet(this.connection, `${this.realmRole(name)}/management/permissions`);
  }

  updateRealmManagementPermissions(name: string, input: ManagementPermission): Promise<ManagementPermission> {
    return this.putPermissions(`${this.realmRole(name)}/management/permissions`, input);
  }

  async getClientManagementPermissions(clientId: string, name: string): Promise<ManagementPermission> {
    return adminGet(this.connection, `${await this.clientRole(clientId, name)}/management/permissions`);
  }

  async updateClientManagementPermissions(
    clientId: string,
    name: string,
    input: ManagementPermission,
  ): Promise<ManagementPermission> {
    return this.putPermissions(`${await this.clientRole(clientId, name)}/management/permissions`, input);
  }

  async hasRole(accessToken: string, role: string): Promise<boolean> {
    try {
      const info = await this.oidc.getUserInfo(accessToken);
      const realmRoles = asArray<string>(asRecord(info['realm_access'])['roles']);
      const client = asRecord(asRecord(info['resource_access'])[this.config.CLIENT_ID]);
      return realmRoles.includes(role) || asArray<string>(client['roles']).includes(role);
    } catch {
      return false;
    }
  }

  private async putPermissions(path: string, json: ManagementPermission): Promise<ManagementPermission> {
    return (await this.connection.admin('PUT', path, { json })).data as ManagementPermission;
  }

  private realmRole(name: string): string {
    return `/roles/${segment(name)}`;
  }

  private async clientRoles(clientId: string): Promise<string> {
    return `/clients/${segment(await resolveClientUuid(this.connection, clientId))}/roles`;
  }

  private async clientRole(clientId: string, name: string): Promise<string> {
    return `${await this.clientRoles(clientId)}/${segment(name)}`;
  }

  private async createRole(path: string, role: KeycloakRole, skipExists: boolean): Promise<void> {
    try {
      await this.connection.admin('POST', path, { json: role, creating: true });
    } catch (error) {
      if (!skipExists || !(error instanceof KeycloakResourceExistsError)) throw error;
    }
  }
}
