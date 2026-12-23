import { adminCreate, adminGet, adminList } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { segment } from '../../internal/payload.js';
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

function at(organizationId: string): string {
  return `/organizations/${segment(organizationId)}`;
}

export class OrganizationsAdapter extends OrganizationsPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  list(query?: OrganizationQuery): Promise<KeycloakOrganization[]> {
    return adminList(this.connection, '/organizations', query);
  }

  async count(query?: OrganizationQuery): Promise<number> {
    return Number(await adminGet(this.connection, '/organizations/count', query));
  }

  get(organizationId: string): Promise<KeycloakOrganization> {
    return adminGet(this.connection, at(organizationId));
  }

  create(input: OrganizationInput): Promise<string> {
    return adminCreate(this.connection, '/organizations', input);
  }

  async update(organizationId: string, input: Partial<OrganizationInput>): Promise<void> {
    const current = await this.get(organizationId);
    await this.connection.admin('PUT', at(organizationId), { json: { ...current, ...input } });
  }

  async delete(organizationId: string): Promise<void> {
    await this.connection.admin('DELETE', at(organizationId));
  }

  listForUser(userId: string): Promise<KeycloakOrganization[]> {
    return adminList(this.connection, `/organizations/members/${segment(userId)}/organizations`);
  }

  listMembers(organizationId: string, query?: OrganizationMemberQuery): Promise<KeycloakOrganizationMember[]> {
    return adminList(this.connection, `${at(organizationId)}/members`, query);
  }

  async countMembers(organizationId: string): Promise<number> {
    return Number(await adminGet(this.connection, `${at(organizationId)}/members/count`));
  }

  getMember(organizationId: string, userId: string): Promise<KeycloakOrganizationMember> {
    return adminGet(this.connection, `${at(organizationId)}/members/${segment(userId)}`);
  }

  async addUser(userId: string, organizationId: string): Promise<void> {
    await this.connection.admin('POST', `${at(organizationId)}/members`, { json: userId });
  }

  async removeUser(userId: string, organizationId: string): Promise<void> {
    await this.connection.admin('DELETE', `${at(organizationId)}/members/${segment(userId)}`);
  }

  async updateMemberMembershipType(
    organizationId: string,
    userId: string,
    membershipType: OrganizationMembershipType,
  ): Promise<void> {
    await this.connection.admin('PUT', `${at(organizationId)}/members/${segment(userId)}/membership-type`, {
      json: membershipType,
    });
  }

  listIdentityProviders(organizationId: string): Promise<KeycloakOrganizationIdentityProvider[]> {
    return adminList(this.connection, `${at(organizationId)}/identity-providers`);
  }

  getIdentityProvider(organizationId: string, alias: string): Promise<KeycloakOrganizationIdentityProvider> {
    return adminGet(this.connection, `${at(organizationId)}/identity-providers/${segment(alias)}`);
  }

  async addIdentityProvider(organizationId: string, alias: string): Promise<void> {
    await this.connection.admin('POST', `${at(organizationId)}/identity-providers`, { json: alias });
  }

  async updateIdentityProvider(
    organizationId: string,
    alias: string,
    link: OrganizationIdentityProviderLink,
  ): Promise<void> {
    await this.connection.admin('PUT', `${at(organizationId)}/identity-providers/${segment(alias)}`, { json: link });
  }

  async removeIdentityProvider(organizationId: string, alias: string): Promise<void> {
    await this.connection.admin('DELETE', `${at(organizationId)}/identity-providers/${segment(alias)}`);
  }

  listInvitations(organizationId: string, query?: object): Promise<KeycloakOrganizationInvitation[]> {
    return adminList(this.connection, `${at(organizationId)}/invitations`, query);
  }

  getInvitation(organizationId: string, invitationId: string): Promise<KeycloakOrganizationInvitation> {
    return adminGet(this.connection, `${at(organizationId)}/invitations/${segment(invitationId)}`);
  }

  async deleteInvitation(organizationId: string, invitationId: string): Promise<void> {
    await this.connection.admin('DELETE', `${at(organizationId)}/invitations/${segment(invitationId)}`);
  }

  async resendInvitation(organizationId: string, invitationId: string): Promise<void> {
    await this.connection.admin('POST', `${at(organizationId)}/invitations/${segment(invitationId)}/resend`);
  }
}
