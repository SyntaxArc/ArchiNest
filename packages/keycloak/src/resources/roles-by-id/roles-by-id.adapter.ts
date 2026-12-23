import { adminGet, adminList } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { segment } from '../../internal/payload.js';
import type { KeycloakRole, RoleQuery } from '../roles/roles.types.js';
import type { ManagementPermission } from '../shared/management-permission.types.js';
import { RolesByIdPort } from './roles-by-id.port.js';

function at(roleId: string): string {
  return `/roles-by-id/${segment(roleId)}`;
}

export class RolesByIdAdapter extends RolesByIdPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  get(roleId: string): Promise<KeycloakRole> {
    return adminGet(this.connection, at(roleId));
  }

  async update(roleId: string, input: Partial<KeycloakRole>): Promise<void> {
    const current = await this.get(roleId);
    await this.connection.admin('PUT', at(roleId), { json: { ...current, ...input } });
  }

  async delete(roleId: string): Promise<void> {
    await this.connection.admin('DELETE', at(roleId));
  }

  listComposites(roleId: string, query?: RoleQuery): Promise<KeycloakRole[]> {
    return adminList(this.connection, `${at(roleId)}/composites`, query);
  }

  listRealmComposites(roleId: string): Promise<KeycloakRole[]> {
    return adminList(this.connection, `${at(roleId)}/composites/realm`);
  }

  listClientComposites(roleId: string, clientUuid: string): Promise<KeycloakRole[]> {
    return adminList(this.connection, `${at(roleId)}/composites/clients/${segment(clientUuid)}`);
  }

  async addComposites(roleId: string, roles: KeycloakRole[]): Promise<void> {
    await this.connection.admin('POST', `${at(roleId)}/composites`, { json: roles });
  }

  async removeComposites(roleId: string, roles: KeycloakRole[]): Promise<void> {
    await this.connection.admin('DELETE', `${at(roleId)}/composites`, { json: roles });
  }

  getManagementPermissions(roleId: string): Promise<ManagementPermission> {
    return adminGet(this.connection, `${at(roleId)}/management/permissions`);
  }

  async updateManagementPermissions(roleId: string, input: ManagementPermission): Promise<ManagementPermission> {
    const response = await this.connection.admin('PUT', `${at(roleId)}/management/permissions`, { json: input });
    return response.data as ManagementPermission;
  }
}
