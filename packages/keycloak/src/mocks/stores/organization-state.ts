import type {
  KeycloakOrganization,
  KeycloakOrganizationIdentityProvider,
  KeycloakOrganizationInvitation,
  OrganizationIdentityProviderLink,
  OrganizationMembershipType,
} from '../../resources/organizations/organizations.types.js';

export interface MockOrganizationGroup {
  id: string;
  organizationId: string;
  parentId: string | undefined;
  name: string;
  path: string;
  attributes: Record<string, string[]>;
  description: string | undefined;
  members: Set<string>;
  realmRoles: Set<string>;
  clientRoles: Map<string, Set<string>>;
}

export interface MockOrganization {
  representation: KeycloakOrganization;
  members: Map<string, OrganizationMembershipType>;
  identityProviders: Map<string, OrganizationIdentityProviderLink & KeycloakOrganizationIdentityProvider>;
  invitations: Map<string, KeycloakOrganizationInvitation>;
}

export class OrganizationState {
  readonly organizations = new Map<string, MockOrganization>();
  readonly groups = new Map<string, MockOrganizationGroup>();

  clear(): void {
    this.organizations.clear();
    this.groups.clear();
  }
}
