export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  tokenType: string;
  expiresIn: number;
  refreshExpiresIn?: number;
  scope?: string;
  sessionState?: string;
  issuedTokenType?: string;
}

export interface PasswordGrantOptions {
  scope?: string;
  totp?: string;
}

export interface ClientCredentialsOptions {
  scope?: string;
}

export interface TokenExchangeOptions {
  audience?: string;
  scope?: string;
  requestedSubject?: string;
  requestedTokenType?: string;
  subjectTokenType?: string;
  subjectIssuer?: string;
}

export interface TokenIntrospection {
  active: boolean;
  sub?: string;
  username?: string;
  clientId?: string;
  scope?: string;
  exp?: number;
  iat?: number;
  claims: Readonly<Record<string, unknown>>;
}

export type KeycloakUserInfo = Readonly<Record<string, unknown>> & { readonly sub: string };

export type TokenType = 'access_token' | 'refresh_token';

export interface VerifyTokenOptions {
  audience?: string | string[];
  remote?: boolean;
}

export interface RptPermission {
  rsid?: string;
  rsname?: string;
  scopes?: string[];
}

export type PermissionPair = readonly [resource: string, scope: string];
