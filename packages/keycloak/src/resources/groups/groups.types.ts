export interface KeycloakGroup {
  id: string;
  name: string;
  path: string;
  subGroups?: KeycloakGroup[];
  attributes?: Record<string, string[]>;
  [key: string]: unknown;
}

export interface GroupSearchQuery {
  search?: string;
  first?: number;
  max?: number;
  exact?: boolean;
}

export interface UpdateGroupInput {
  name?: string;
  attributes?: Record<string, string[]>;
}
