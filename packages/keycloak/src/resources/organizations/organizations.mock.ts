import { randomUUID } from 'node:crypto';
import { KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import { matches, page } from '../../mocks/mock-store.js';
import type { MockStore } from '../../mocks/mock-store.js';
import type { MockOrganization } from '../../mocks/stores/organization-state.js';
import { OrganizationsPort } from './organizations.port.js';
import type {
  KeycloakOrganization,
  KeycloakOrganizationIdentityProvider,
  KeycloakOrganizationInvitation,
  KeycloakOrganizationMember,
  OrganizationIdentityProviderLink,
  OrganizationInput,
  OrganizationMemberQuery,
  OrganizationMembershipType,
  OrganizationQuery,
} from './organizations.types.js';

export class OrganizationsMock extends OrganizationsPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async list(query?: OrganizationQuery): Promise<KeycloakOrganization[]> {
    return page(this.filtered(query), query?.first, query?.max);
  }

  async count(query?: OrganizationQuery): Promise<number> {
    return this.filtered(query).length;
  }

  async get(organizationId: string): Promise<KeycloakOrganization> {
    return { ...this.require(organizationId).representation };
  }

  async create(input: OrganizationInput): Promise<string> {
    this.requireEnabled();
    this.requireUnique(input.name, input.alias);
    const id: string = randomUUID();
    this.store.organization.organizations.set(id, {
      representation: { enabled: true, ...input, id },
      members: new Map(),
      identityProviders: new Map(),
      invitations: new Map(),
    });
    return id;
  }

  async update(organizationId: string, input: Partial<OrganizationInput>): Promise<void> {
    const organization = this.require(organizationId);
    if (input.name !== undefined && input.name !== organization.representation.name) {
      this.requireUnique(input.name, undefined);
    }
    organization.representation = { ...organization.representation, ...input, id: organizationId };
  }

  async delete(organizationId: string): Promise<void> {
    this.require(organizationId);
    this.store.organization.organizations.delete(organizationId);
    for (const [id, group] of this.store.organization.groups) {
      if (group.organizationId === organizationId) this.store.organization.groups.delete(id);
    }
  }

  async listForUser(userId: string): Promise<KeycloakOrganization[]> {
    this.store.requireUser(userId);
    return [...this.store.organization.organizations.values()]
      .filter((organization) => organization.members.has(userId))
      .map((organization) => ({ ...organization.representation }));
  }

  async listMembers(organizationId: string, query?: OrganizationMemberQuery): Promise<KeycloakOrganizationMember[]> {
    const members = [...this.require(organizationId).members.keys()]
      .map((userId) => this.member(organizationId, userId))
      .filter(
        (member) =>
          matches(member.username, query?.search, query?.exact ?? false) &&
          (query?.membershipType === undefined || member.membershipType === query.membershipType),
      );
    return page(members, query?.first, query?.max);
  }

  async countMembers(organizationId: string): Promise<number> {
    return this.require(organizationId).members.size;
  }

  async getMember(organizationId: string, userId: string): Promise<KeycloakOrganizationMember> {
    return this.member(organizationId, userId);
  }

  async addUser(userId: string, organizationId: string): Promise<void> {
    this.store.requireUser(userId);
    const organization = this.require(organizationId);
    if (organization.members.has(userId)) throw new KeycloakResourceExistsError({ userId });
    organization.members.set(userId, 'UNMANAGED');
  }

  async removeUser(userId: string, organizationId: string): Promise<void> {
    this.member(organizationId, userId);
    this.require(organizationId).members.delete(userId);
    for (const group of this.store.organization.groups.values()) {
      if (group.organizationId === organizationId) group.members.delete(userId);
    }
  }

  async updateMemberMembershipType(
    organizationId: string,
    userId: string,
    membershipType: OrganizationMembershipType,
  ): Promise<void> {
    this.member(organizationId, userId);
    this.require(organizationId).members.set(userId, membershipType);
  }

  async listIdentityProviders(organizationId: string): Promise<KeycloakOrganizationIdentityProvider[]> {
    return [...this.require(organizationId).identityProviders.values()].map((provider) => ({ ...provider }));
  }

  async getIdentityProvider(organizationId: string, alias: string): Promise<KeycloakOrganizationIdentityProvider> {
    return { ...this.provider(organizationId, alias) };
  }

  async addIdentityProvider(organizationId: string, alias: string): Promise<void> {
    const organization = this.require(organizationId);
    const representation = this.store.identity.providers.get(alias)?.representation;
    if (representation === undefined) throw new KeycloakResourceNotFoundError({ alias });
    organization.identityProviders.set(alias, { ...representation, alias, organizationId });
  }

  async updateIdentityProvider(
    organizationId: string,
    alias: string,
    link: OrganizationIdentityProviderLink,
  ): Promise<void> {
    Object.assign(this.provider(organizationId, alias), link);
  }

  async removeIdentityProvider(organizationId: string, alias: string): Promise<void> {
    this.provider(organizationId, alias);
    this.require(organizationId).identityProviders.delete(alias);
  }

  async listInvitations(organizationId: string): Promise<KeycloakOrganizationInvitation[]> {
    return [...this.require(organizationId).invitations.values()].map((invitation) => ({ ...invitation }));
  }

  async getInvitation(organizationId: string, invitationId: string): Promise<KeycloakOrganizationInvitation> {
    const invitation = this.require(organizationId).invitations.get(invitationId);
    if (invitation === undefined) throw new KeycloakResourceNotFoundError({ invitationId });
    return { ...invitation };
  }

  async deleteInvitation(organizationId: string, invitationId: string): Promise<void> {
    await this.getInvitation(organizationId, invitationId);
    this.require(organizationId).invitations.delete(invitationId);
  }

  async resendInvitation(organizationId: string, invitationId: string): Promise<void> {
    await this.getInvitation(organizationId, invitationId);
  }

  private filtered(query: OrganizationQuery | undefined): KeycloakOrganization[] {
    return [...this.store.organization.organizations.values()]
      .map((organization) => ({ ...organization.representation }))
      .filter((organization) => matches(organization.name, query?.search, query?.exact ?? false));
  }

  private require(organizationId: string): MockOrganization {
    const organization = this.store.organization.organizations.get(organizationId);
    if (organization === undefined) throw new KeycloakResourceNotFoundError({ organizationId });
    return organization;
  }

  private requireEnabled(): void {
    if (this.store.realmState.find(this.store.realm)?.representation['organizationsEnabled'] !== true) {
      throw new KeycloakResourceNotFoundError({ reason: 'organizations are not enabled for the realm' });
    }
  }

  private requireUnique(name: string, alias: string | undefined): void {
    for (const { representation } of this.store.organization.organizations.values()) {
      if (representation.name === name || (alias !== undefined && representation.alias === alias)) {
        throw new KeycloakResourceExistsError({ name });
      }
    }
  }

  private member(organizationId: string, userId: string): KeycloakOrganizationMember {
    const membershipType = this.require(organizationId).members.get(userId);
    if (membershipType === undefined) throw new KeycloakResourceNotFoundError({ userId });
    return { ...this.store.requireUser(userId).representation, membershipType };
  }

  private provider(organizationId: string, alias: string): KeycloakOrganizationIdentityProvider {
    const provider = this.require(organizationId).identityProviders.get(alias);
    if (provider === undefined) throw new KeycloakResourceNotFoundError({ alias });
    return provider;
  }
}
