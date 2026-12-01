import type { JSONWebKeySet } from 'jose';
import type { AuthenticatedUser } from '../../nest/authenticated-user.js';
import type {
  ClientCredentialsOptions,
  KeycloakUserInfo,
  PasswordGrantOptions,
  TokenExchangeOptions,
  TokenIntrospection,
  TokenSet,
  TokenType,
  VerifyTokenOptions,
} from './oidc.types.js';

export abstract class OidcPort {
  abstract getToken(username: string, password: string, options?: PasswordGrantOptions): Promise<TokenSet>;
  abstract getClientCredentialsToken(options?: ClientCredentialsOptions): Promise<TokenSet>;
  abstract getTokenFromCode(code: string, redirectUri: string, codeVerifier?: string): Promise<TokenSet>;
  abstract refreshToken(refreshToken: string): Promise<TokenSet>;
  abstract exchangeToken(subjectToken: string, options?: TokenExchangeOptions): Promise<TokenSet>;
  abstract logout(refreshToken: string): Promise<void>;
  abstract revokeToken(token: string, tokenType?: TokenType): Promise<void>;
  abstract introspectToken(token: string): Promise<TokenIntrospection>;
  abstract getUserInfo(accessToken: string): Promise<KeycloakUserInfo>;
  abstract verifyToken(accessToken: string, options?: VerifyTokenOptions): Promise<AuthenticatedUser>;
  abstract getJwks(): Promise<JSONWebKeySet>;
  abstract getWellKnownConfiguration(): Promise<Record<string, unknown>>;
}
