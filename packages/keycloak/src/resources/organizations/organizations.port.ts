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

export abstract class OrganizationsPort {
  abstract list(query?: OrganizationQuery): Promise<KeycloakOrganization[]>;
  abstract count(query?: OrganizationQuery): Promise<number>;
  abstract get(organizationId: string): Promise<KeycloakOrganization>;
  abstract create(input: OrganizationInput): Promise<string>;
  abstract update(organizationId: string, input: Partial<OrganizationInput>): Promise<void>;
  abstract delete(organizationId: string): Promise<void>;
  abstract listForUser(userId: string): Promise<KeycloakOrganization[]>;

  abstract listMembers(organizationId: string, query?: OrganizationMemberQuery): Promise<KeycloakOrganizationMember[]>;
  abstract countMembers(organizationId: string): Promise<number>;
  abstract getMember(organizationId: string, userId: string): Promise<KeycloakOrganizationMember>;
  abstract addUser(userId: string, organizationId: string): Promise<void>;
  abstract removeUser(userId: string, organizationId: string): Promise<void>;
  abstract updateMemberMembershipType(
    organizationId: string,
    userId: string,
    membershipType: OrganizationMembershipType,
  ): Promise<void>;

  abstract listIdentityProviders(organizationId: string): Promise<KeycloakOrganizationIdentityProvider[]>;
  abstract getIdentityProvider(organizationId: string, alias: string): Promise<KeycloakOrganizationIdentityProvider>;
  abstract addIdentityProvider(organizationId: string, alias: string): Promise<void>;
  abstract updateIdentityProvider(
    organizationId: string,
    alias: string,
    link: OrganizationIdentityProviderLink,
  ): Promise<void>;
  abstract removeIdentityProvider(organizationId: string, alias: string): Promise<void>;

  abstract listInvitations(organizationId: string, query?: object): Promise<KeycloakOrganizationInvitation[]>;
  abstract getInvitation(organizationId: string, invitationId: string): Promise<KeycloakOrganizationInvitation>;
  abstract deleteInvitation(organizationId: string, invitationId: string): Promise<void>;
  abstract resendInvitation(organizationId: string, invitationId: string): Promise<void>;
}
