import { Injectable } from '@nestjs/common';
import { KeycloakPort } from '@archinest/keycloak';
import type { TokenSet } from '@archinest/keycloak';
import type { IssuedTokens } from '@/models/types/auth.types.js';

function toIssuedTokens(tokens: TokenSet): IssuedTokens {
  return {
    accessToken: tokens.accessToken,
    ...(tokens.refreshToken === undefined ? {} : { refreshToken: tokens.refreshToken }),
    tokenType: tokens.tokenType,
    expiresIn: tokens.expiresIn,
  };
}

@Injectable()
export class AuthKeycloakAdapter {
  constructor(private readonly keycloak: KeycloakPort) {}

  async passwordGrant(username: string, password: string): Promise<IssuedTokens> {
    return toIssuedTokens(await this.keycloak.oidc.getToken(username, password));
  }

  async refreshGrant(refreshToken: string): Promise<IssuedTokens> {
    return toIssuedTokens(await this.keycloak.oidc.refreshToken(refreshToken));
  }

  endSession(refreshToken: string): Promise<void> {
    return this.keycloak.oidc.logout(refreshToken);
  }
}
