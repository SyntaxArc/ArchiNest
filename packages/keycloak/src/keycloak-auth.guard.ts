import { Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PublicMetadata } from './keycloak.decorators.js';
import { KeycloakMissingTokenError } from './keycloak.errors.js';
import { KeycloakPort } from './keycloak.port.js';
import { KeycloakTokenExtractor } from './token-extractor.js';
import type { KeycloakRequestLike } from './token-extractor.js';

@Injectable()
export class KeycloakAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly keycloak: KeycloakPort,
    private readonly extractor: KeycloakTokenExtractor,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride(PublicMetadata, [context.getHandler(), context.getClass()]);
    if (isPublic === true) return true;
    if (context.getType() !== 'http') {
      throw new KeycloakMissingTokenError({ reason: 'only http contexts are supported' });
    }
    const request = context.switchToHttp().getRequest<KeycloakRequestLike>();
    const token = this.extractor.extract(request);
    if (token === undefined) throw new KeycloakMissingTokenError();
    request.user = await this.keycloak.verifyToken(token);
    return true;
  }
}
