export interface ClientScopeInput {
  name: string;
  description?: string;
  protocol?: string;
  attributes?: Record<string, string>;
  [key: string]: unknown;
}

export interface KeycloakClientScope extends ClientScopeInput {
  id: string;
}

export type ClientScopeAssignment = 'default' | 'optional';
