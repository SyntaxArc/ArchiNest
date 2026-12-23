export interface UmaScope {
  id?: string;
  name?: string;
  icon_uri?: string;
}

export interface UmaResource {
  _id?: string;
  name?: string;
  type?: string;
  uris?: string[];
  resource_scopes?: UmaScope[];
  scopes?: UmaScope[];
  icon_uri?: string;
  owner?: { id?: string; name?: string };
  ownerManagedAccess?: boolean;
  displayName?: string;
  attributes?: Record<string, string[]>;
}

export interface UmaResourceInput {
  name?: string;
  type?: string;
  uri?: string;
  uris?: string[];
  scopes?: (string | UmaScope)[];
  resource_scopes?: (string | UmaScope)[];
  icon_uri?: string;
  owner?: string | { id?: string; name?: string };
  ownerManagedAccess?: boolean;
  displayName?: string;
  attributes?: Record<string, string[]>;
}

export interface UmaPolicy {
  id?: string;
  name?: string;
  description?: string;
  type?: string;
  logic?: string;
  decisionStrategy?: string;
  owner?: string;
  scopes?: string[];
  roles?: string[];
  groups?: string[];
  clients?: string[];
  users?: string[];
  condition?: string;
}

export interface UmaResourceFilter {
  name?: string;
  exactName?: boolean;
  uri?: string;
  owner?: string;
  type?: string;
  scope?: string;
  matchingUri?: boolean;
  first?: number;
  max?: number;
}

export interface UmaPolicyFilter {
  resource?: string;
  name?: string;
  scope?: string;
  first?: number;
  max?: number;
}

export interface UmaPermission {
  resource?: string;
  scope?: string;
}

export interface UmaTicket {
  ticket: string;
}
