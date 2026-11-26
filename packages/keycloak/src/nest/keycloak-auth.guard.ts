import { KeycloakMissingTokenError } from '@archinest/core';
import { Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { OidcPort } from '../protocols/oidc/oidc.port.js';
import { PublicMetadata } from './auth.decorators.js';
import { KeycloakTokenExtractor } from './token-extractor.js';
import type { KeycloakRequestLike } from './token-extractor.js';

@Injectable()
export class KeycloakAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly oidc: OidcPort,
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
    request.user = await this.oidc.verifyToken(token);
    return true;
  }
}
