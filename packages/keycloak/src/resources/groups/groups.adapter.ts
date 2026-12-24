import { KeycloakResourceExistsError } from '@archinest/core';
import { adminGet, adminList } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { asArray, asRecord, createdId, segment } from '../../internal/payload.js';
import type { ManagementPermission } from '../shared/management-permission.types.js';
import type { KeycloakUser } from '../users/users.types.js';
import { GroupsPort } from './groups.port.js';
import type {
  CreateGroupInput,
  GroupSearchQuery,
  KeycloakGroup,
  UpdateGroupInput,
  UserGroupsQuery,
} from './groups.types.js';

const CHILDREN_PAGE = 100;

export class GroupsAdapter extends GroupsPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  async list(query?: GroupSearchQuery, fullHierarchy = false): Promise<KeycloakGroup[]> {
    const response = await this.connection.admin('GET', '/groups', {
      query: { search: query?.search, first: query?.first, max: query?.max, exact: query?.exact },
    });
    return this.expanded(asArray<KeycloakGroup>(response.data), fullHierarchy);
  }

  async get(groupId: string, fullHierarchy = false): Promise<KeycloakGroup> {
    const response = await this.connection.admin('GET', `/groups/${segment(groupId)}`);
    const group = response.data as KeycloakGroup;
    return fullHierarchy ? this.withSubGroups(group) : group;
  }

  async create(group: string | CreateGroupInput, parentId?: string, skipExists = false): Promise<string> {
    const json = typeof group === 'string' ? { name: group } : group;
    const path = parentId === undefined ? '/groups' : `/groups/${segment(parentId)}/children`;
    try {
      return createdId(await this.connection.admin('POST', path, { json, creating: true }));
    } catch (error) {
      if (!skipExists || !(error instanceof KeycloakResourceExistsError)) throw error;
      const parentPath = parentId === undefined ? '' : (await this.get(parentId)).path;
      return (await this.getByPath(`${parentPath}/${json.name}`)).id;
    }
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

  async listForUser(userId: string, query?: UserGroupsQuery): Promise<KeycloakGroup[]> {
    const response = await this.connection.admin('GET', `/users/${segment(userId)}/groups`, {
      query: {
        search: query?.search,
        first: query?.first,
        max: query?.max,
        briefRepresentation: query?.briefRepresentation,
      },
    });
    return asArray<KeycloakGroup>(response.data);
  }

  getByPath(path: string): Promise<KeycloakGroup> {
    const encoded = path.replace(/^\/+/, '').split('/').map(segment).join('/');
    return adminGet(this.connection, `/group-by-path/${encoded}`);
  }

  async listChildren(groupId: string, query?: GroupSearchQuery, fullHierarchy = false): Promise<KeycloakGroup[]> {
    const children = await adminList<KeycloakGroup>(this.connection, `/groups/${segment(groupId)}/children`, query);
    return this.expanded(children, fullHierarchy);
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

  private async expanded(groups: KeycloakGroup[], fullHierarchy: boolean): Promise<KeycloakGroup[]> {
    if (!fullHierarchy) return groups;
    const result: KeycloakGroup[] = [];
    for (const group of groups) result.push(await this.withSubGroups(group));
    return result;
  }

  private async withSubGroups(group: KeycloakGroup): Promise<KeycloakGroup> {
    const children: KeycloakGroup[] = [];
    let page: KeycloakGroup[];
    do {
      page = await this.listChildren(group.id, { first: children.length, max: CHILDREN_PAGE }, false);
      children.push(...page);
    } while (page.length === CHILDREN_PAGE);
    return { ...group, subGroups: await this.expanded(children, true) };
  }
}
