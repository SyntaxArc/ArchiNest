import type { KeycloakRole } from '../roles/roles.types.js';

export interface KeycloakOrganizationDomain {
  name: string;
  verified?: boolean;
}

export interface OrganizationInput {
  name: string;
  alias: string;
  enabled?: boolean;
  description?: string;
  redirectUrl?: string;
  attributes?: Record<string, string[]>;
  domains?: KeycloakOrganizationDomain[];
  [key: string]: unknown;
}

export interface KeycloakOrganization extends OrganizationInput {
  id: string;
}

export interface OrganizationQuery {
  search?: string;
  exact?: boolean;
  q?: string;
  briefRepresentation?: boolean;
  first?: number;
  max?: number;
}

export interface OrganizationMemberQuery {
  search?: string;
  exact?: boolean;
  membershipType?: string;
  first?: number;
  max?: number;
}

export type OrganizationMembershipType = 'MANAGED' | 'UNMANAGED';

export interface KeycloakOrganizationMember {
  id: string;
  username: string;
  membershipType?: string;
  [key: string]: unknown;
}

export interface KeycloakOrganizationInvitation {
  id: string;
  email?: string;
  status?: string;
  [key: string]: unknown;
}

export interface OrganizationIdentityProviderLink {
  organizationId?: string;
  autoMembership?: boolean;
  membershipType?: string;
}

export interface KeycloakOrganizationIdentityProvider {
  alias: string;
  providerId?: string;
  enabled?: boolean;
  [key: string]: unknown;
}

export interface OrganizationGroupInput {
  name?: string;
  description?: string;
  attributes?: Record<string, string[]>;
  [key: string]: unknown;
}

export interface KeycloakOrganizationGroup {
  id: string;
  name: string;
  path: string;
  subGroups?: KeycloakOrganizationGroup[];
  [key: string]: unknown;
}

export interface KeycloakRoleMappings {
  realmMappings?: KeycloakRole[];
  clientMappings?: Record<string, { id?: string; client?: string; mappings?: KeycloakRole[] }>;
}
