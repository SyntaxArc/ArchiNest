export interface KeycloakRealm {
  realm: string;
  enabled?: boolean;
  displayName?: string;
  sslRequired?: string;
  accessTokenLifespan?: number;
  ssoSessionIdleTimeout?: number;
  [key: string]: unknown;
}

export interface RealmKey {
  kid: string;
  algorithm?: string;
  type?: string;
  status?: string;
  use?: string;
  [key: string]: unknown;
}
