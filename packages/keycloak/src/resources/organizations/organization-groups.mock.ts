import { randomUUID } from 'node:crypto';
import { KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import { page } from '../../mocks/mock-store.js';
import type { MockStore } from '../../mocks/mock-store.js';
import type { MockOrganizationGroup } from '../../mocks/stores/organization-state.js';
import type { KeycloakRole } from '../roles/roles.types.js';
import type { KeycloakUser } from '../users/users.types.js';
import { OrganizationGroupsPort } from './organization-groups.port.js';
import type { KeycloakOrganizationGroup, KeycloakRoleMappings, OrganizationGroupInput } from './organizations.types.js';

type Paging = { first?: number; max?: number };

export class OrganizationGroupsMock extends OrganizationGroupsPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async list(organizationId: string, query?: Paging): Promise<KeycloakOrganizationGroup[]> {
    this.requireOrganization(organizationId);
    return page(
      this.all(organizationId).filter((group) => group.parentId === undefined).map((group) => this.view(group)),
      query?.first,
      query?.max,
    );
  }

  async get(organizationId: string, groupId: string): Promise<KeycloakOrganizationGroup> {
    return this.view(this.require(organizationId, groupId));
  }

  async getByPath(organizationId: string, path: string): Promise<KeycloakOrganizationGroup> {
    const wanted = `/${path.replace(/^\/+/, '')}`;
    const group = this.all(organizationId).find((candidate) => candidate.path === wanted);
    if (group === undefined) throw new KeycloakResourceNotFoundError({ path });
    return this.view(group);
  }

  async create(organizationId: string, input: OrganizationGroupInput): Promise<string> {
    this.requireOrganization(organizationId);
    return this.add(organizationId, undefined, input);
  }

  async update(organizationId: string, groupId: string, input: OrganizationGroupInput): Promise<void> {
    const group = this.require(organizationId, groupId);
    if (input.name !== undefined) {
      group.path = `${group.path.slice(0, group.path.lastIndexOf('/'))}/${input.name}`;
      group.name = input.name;
    }
    if (input.attributes !== undefined) group.attributes = input.attributes;
    if (input.description !== undefined) group.description = input.description;
  }

  async delete(organizationId: string, groupId: string): Promise<void> {
    this.require(organizationId, groupId);
    const doomed = new Set<string>([groupId]);
    for (const group of this.all(organizationId)) {
      if (group.parentId !== undefined && doomed.has(group.parentId)) doomed.add(group.id);
    }
    for (const id of doomed) this.store.organization.groups.delete(id);
  }

  async listChildren(organizationId: string, groupId: string, query?: Paging): Promise<KeycloakOrganizationGroup[]> {
    this.require(organizationId, groupId);
    const children = this.all(organizationId).filter((group) => group.parentId === groupId);
    return page(children.map((group) => this.view(group)), query?.first, query?.max);
  }

  async createSubgroup(organizationId: string, groupId: string, input: OrganizationGroupInput): Promise<string> {
    return this.add(organizationId, this.require(organizationId, groupId), input);
  }

  async listMembers(organizationId: string, groupId: string, query?: Paging): Promise<KeycloakUser[]> {
    const users = [...this.require(organizationId, groupId).members].map((id) => ({
      ...this.store.requireUser(id).representation,
    }));
    return page(users, query?.first, query?.max);
  }

  async addUser(organizationId: string, groupId: string, userId: string): Promise<void> {
    const group = this.require(organizationId, groupId);
    if (!this.requireOrganization(organizationId).members.has(userId)) {
      throw new KeycloakResourceNotFoundError({ userId, reason: 'not an organization member' });
    }
    group.members.add(userId);
  }

  async removeUser(organizationId: string, groupId: string, userId: string): Promise<void> {
    if (!this.require(organizationId, groupId).members.delete(userId)) throw new KeycloakResourceNotFoundError({ userId });
  }

  async listForMember(organizationId: string, userId: string, query?: Paging): Promise<KeycloakOrganizationGroup[]> {
    const groups = this.all(organizationId).filter((group) => group.members.has(userId));
    return page(groups.map((group) => this.view(group)), query?.first, query?.max);
  }

  async listForIdentityProvider(organizationId: string, alias: string): Promise<KeycloakOrganizationGroup[]> {
    if (!this.requireOrganization(organizationId).identityProviders.has(alias)) {
      throw new KeycloakResourceNotFoundError({ alias });
    }
    return [];
  }

  async getRoleMappings(organizationId: string, groupId: string): Promise<KeycloakRoleMappings> {
    const group = this.require(organizationId, groupId);
    const clientMappings = Object.fromEntries(
      [...group.clientRoles].map(([uuid, names]) => {
        const client = this.store.requireClient(uuid);
        const clientId = client.representation.clientId;
        return [clientId, { id: uuid, client: clientId, mappings: this.clientRoleViews(uuid, names) }];
      }),
    );
    return { realmMappings: await this.listRealmRoles(organizationId, groupId), clientMappings };
  }

  async listRealmRoles(organizationId: string, groupId: string): Promise<KeycloakRole[]> {
    return [...this.require(organizationId, groupId).realmRoles].map((name) => ({ ...this.store.requireRealmRole(name) }));
  }

  async listAvailableRealmRoles(organizationId: string, groupId: string): Promise<KeycloakRole[]> {
    const assigned = this.require(organizationId, groupId).realmRoles;
    return [...this.store.realmRoles.values()].filter((role) => !assigned.has(role.name)).map((role) => ({ ...role }));
  }

  listCompositeRealmRoles(organizationId: string, groupId: string): Promise<KeycloakRole[]> {
    return this.listRealmRoles(organizationId, groupId);
  }

  async assignRealmRoles(organizationId: string, groupId: string, roles: KeycloakRole[]): Promise<void> {
    const group = this.require(organizationId, groupId);
    for (const role of roles) group.realmRoles.add(this.store.requireRealmRole(role.name).name);
  }

  async unassignRealmRoles(organizationId: string, groupId: string, roles: KeycloakRole[]): Promise<void> {
    const group = this.require(organizationId, groupId);
    for (const role of roles) group.realmRoles.delete(role.name);
  }

  async listClientRoles(organizationId: string, groupId: string, clientUuid: string): Promise<KeycloakRole[]> {
    const assigned = this.require(organizationId, groupId).clientRoles.get(clientUuid) ?? new Set<string>();
    return this.clientRoleViews(clientUuid, assigned);
  }

  async listAvailableClientRoles(organizationId: string, groupId: string, clientUuid: string): Promise<KeycloakRole[]> {
    const assigned = this.require(organizationId, groupId).clientRoles.get(clientUuid) ?? new Set<string>();
    return [...this.store.requireClient(clientUuid).roles.values()].filter((role) => !assigned.has(role.name));
  }

  listCompositeClientRoles(organizationId: string, groupId: string, clientUuid: string): Promise<KeycloakRole[]> {
    return this.listClientRoles(organizationId, groupId, clientUuid);
  }

  async assignClientRoles(
    organizationId: string,
    groupId: string,
    clientUuid: string,
    roles: KeycloakRole[],
  ): Promise<void> {
    const group = this.require(organizationId, groupId);
    const known = this.store.requireClient(clientUuid).roles;
    const assigned = group.clientRoles.get(clientUuid) ?? new Set<string>();
    for (const role of roles) {
      if (!known.has(role.name)) throw new KeycloakResourceNotFoundError({ role: role.name });
      assigned.add(role.name);
    }
    group.clientRoles.set(clientUuid, assigned);
  }

  async unassignClientRoles(
    organizationId: string,
    groupId: string,
    clientUuid: string,
    roles: KeycloakRole[],
  ): Promise<void> {
    const assigned = this.require(organizationId, groupId).clientRoles.get(clientUuid);
    for (const role of roles) assigned?.delete(role.name);
  }

  private clientRoleViews(clientUuid: string, names: Iterable<string>): KeycloakRole[] {
    const known = this.store.requireClient(clientUuid).roles;
    return [...names].flatMap((name) => known.get(name) ?? []);
  }

  private requireOrganization(organizationId: string) {
    const organization = this.store.organization.organizations.get(organizationId);
    if (organization === undefined) throw new KeycloakResourceNotFoundError({ organizationId });
    return organization;
  }

  private require(organizationId: string, groupId: string): MockOrganizationGroup {
    const group = this.store.organization.groups.get(groupId);
    if (group === undefined || group.organizationId !== organizationId) throw new KeycloakResourceNotFoundError({ groupId });
    return group;
  }

  private all(organizationId: string): MockOrganizationGroup[] {
    return [...this.store.organization.groups.values()].filter((group) => group.organizationId === organizationId);
  }

  private add(organizationId: string, parent: MockOrganizationGroup | undefined, input: OrganizationGroupInput): string {
    const name = input.name ?? '';
    const path = `${parent?.path ?? ''}/${name}`;
    if (this.all(organizationId).some((group) => group.path === path)) throw new KeycloakResourceExistsError({ name });
    const id: string = randomUUID();
    this.store.organization.groups.set(id, {
      id,
      organizationId,
      parentId: parent?.id,
      name,
      path,
      attributes: input.attributes ?? {},
      description: input.description,
      members: new Set(),
      realmRoles: new Set(),
      clientRoles: new Map(),
    });
    return id;
  }

  private view(group: MockOrganizationGroup): KeycloakOrganizationGroup {
    return {
      id: group.id,
      name: group.name,
      path: group.path,
      attributes: { ...group.attributes },
      subGroups: this.all(group.organizationId)
        .filter((child) => child.parentId === group.id)
        .map((child) => this.view(child)),
    };
  }
}
