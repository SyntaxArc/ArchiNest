export interface IdentityProviderInput {
  alias: string;
  displayName?: string;
  providerId?: string;
  enabled?: boolean;
  trustEmail?: boolean;
  storeToken?: boolean;
  linkOnly?: boolean;
  hideOnLogin?: boolean;
  firstBrokerLoginFlowAlias?: string;
  postBrokerLoginFlowAlias?: string;
  config?: Record<string, string>;
  [key: string]: unknown;
}

export interface KeycloakIdentityProvider extends IdentityProviderInput {
  internalId?: string;
}

export interface IdentityProviderQuery {
  search?: string;
  briefRepresentation?: boolean;
  first?: number;
  max?: number;
}

export interface IdentityProviderMapperInput {
  name: string;
  identityProviderAlias?: string;
  identityProviderMapper: string;
  config?: Record<string, string>;
  [key: string]: unknown;
}

export interface KeycloakIdentityProviderMapper extends IdentityProviderMapperInput {
  id: string;
}

export interface ManagementPermission {
  enabled: boolean;
  resource?: string;
  scopePermissions?: Record<string, string>;
}
