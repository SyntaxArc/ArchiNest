export interface CreateClientInput {
  clientId: string;
  name?: string;
  description?: string;
  enabled?: boolean;
  protocol?: string;
  publicClient?: boolean;
  serviceAccountsEnabled?: boolean;
  standardFlowEnabled?: boolean;
  directAccessGrantsEnabled?: boolean;
  redirectUris?: string[];
  webOrigins?: string[];
  rootUrl?: string;
  [key: string]: unknown;
}

export interface KeycloakClient extends CreateClientInput {
  id: string;
}

export interface ClientSearchQuery {
  clientId?: string;
  search?: boolean;
  first?: number;
  max?: number;
}

export interface ClientEvaluationQuery {
  scope?: string;
  userId?: string;
  audience?: string;
}

export interface ClientSessionsQuery {
  first?: number;
  max?: number;
}

export interface ClientSecretRepresentation {
  type?: string;
  value?: string;
}

export interface ProtocolMapperEvaluation {
  mapperId?: string;
  mapperName?: string;
  containerId?: string;
  protocolMapper?: string;
  [key: string]: unknown;
}
