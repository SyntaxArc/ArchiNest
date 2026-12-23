import { adminGet, adminList } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { asArray, asRecord, createdId, segment } from '../../internal/payload.js';
import type { ManagementPermission } from '../shared/management-permission.types.js';
import type { KeycloakUser } from '../users/users.types.js';
import { GroupsPort } from './groups.port.js';
import type { GroupSearchQuery, KeycloakGroup, UpdateGroupInput } from './groups.types.js';

export class GroupsAdapter extends GroupsPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  async list(query?: GroupSearchQuery): Promise<KeycloakGroup[]> {
    const response = await this.connection.admin('GET', '/groups', {
      query: { search: query?.search, first: query?.first, max: query?.max, exact: query?.exact },
    });
    return asArray<KeycloakGroup>(response.data);
  }

  async get(groupId: string): Promise<KeycloakGroup> {
    const response = await this.connection.admin('GET', `/groups/${segment(groupId)}`);
    return response.data as KeycloakGroup;
  }

  async create(name: string, parentId?: string): Promise<string> {
    const path = parentId === undefined ? '/groups' : `/groups/${segment(parentId)}/children`;
    const response = await this.connection.admin('POST', path, { json: { name }, creating: true });
    return createdId(response);
  }

  async update(groupId: string, input: UpdateGroupInput): Promise<void> {
    const current = await this.get(groupId);
    await this.connection.admin('PUT', `/groups/${segment(groupId)}`, { json: { ...current, ...input } });
  }

  async delete(groupId: string): Promise<void> {
    await this.connection.admin('DELETE', `/groups/${segment(groupId)}`);
  }

  async listMembers(groupId: string, first?: number, max?: number): Promise<KeycloakUser[]> {
    const response = await this.connection.admin('GET', `/groups/${segment(groupId)}/members`, {
      query: { first, max },
    });
    return asArray<KeycloakUser>(response.data);
  }

  async addUser(userId: string, groupId: string): Promise<void> {
    await this.connection.admin('PUT', `/users/${segment(userId)}/groups/${segment(groupId)}`);
  }

  async removeUser(userId: string, groupId: string): Promise<void> {
    await this.connection.admin('DELETE', `/users/${segment(userId)}/groups/${segment(groupId)}`);
  }

  async listForUser(userId: string): Promise<KeycloakGroup[]> {
    const response = await this.connection.admin('GET', `/users/${segment(userId)}/groups`);
    return asArray<KeycloakGroup>(response.data);
  }

  getByPath(path: string): Promise<KeycloakGroup> {
    const encoded = path.replace(/^\/+/, '').split('/').map(segment).join('/');
    return adminGet(this.connection, `/group-by-path/${encoded}`);
  }

  listChildren(groupId: string, query?: GroupSearchQuery): Promise<KeycloakGroup[]> {
    return adminList(this.connection, `/groups/${segment(groupId)}/children`, query);
  }

  async count(query?: GroupSearchQuery): Promise<number> {
    const data = await adminGet(this.connection, '/groups/count', query);
    return Number(asRecord(data)['count'] ?? 0);
  }

  getManagementPermissions(groupId: string): Promise<ManagementPermission> {
    return adminGet(this.connection, `/groups/${segment(groupId)}/management/permissions`);
  }

  async updateManagementPermissions(groupId: string, input: ManagementPermission): Promise<ManagementPermission> {
    const response = await this.connection.admin('PUT', `/groups/${segment(groupId)}/management/permissions`, {
      json: input,
    });
    return response.data as ManagementPermission;
  }
}
