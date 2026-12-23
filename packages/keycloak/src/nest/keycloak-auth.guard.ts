import { isOrganizationScope, KeycloakConfigSection, KeycloakMissingTokenError, selectOrganization } from '@archinest/core';
import { Injectable, Logger } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { OidcPort } from '../protocols/oidc/oidc.port.js';
import { OrganizationRequirementMetadata, PublicMetadata } from './auth.decorators.js';
import type { AuthenticatedUser } from './authenticated-user.js';
import { KeycloakRemoteCache } from './remote-cache.js';
import { KeycloakTokenExtractor } from './token-extractor.js';
import type { KeycloakRequestLike } from './token-extractor.js';

@Injectable()
export class KeycloakAuthGuard implements CanActivate {
  private readonly logger = new Logger(KeycloakAuthGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly oidc: OidcPort,
    private readonly extractor: KeycloakTokenExtractor,
    private readonly config: KeycloakConfigSection,
    private readonly cache: KeycloakRemoteCache,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride(PublicMetadata, targets) === true) return true;
    if (context.getType() !== 'http') {
      throw new KeycloakMissingTokenError({ reason: 'only http contexts are supported' });
    }
    const request = context.switchToHttp().getRequest<KeycloakRequestLike>();
    const token = this.extractor.extract(request);
    if (token === undefined) throw new KeycloakMissingTokenError();
    const verified = (await this.oidc.verifyToken(token)).withSession({ token });
    const user = await this.withUserInfo(verified, token);
    const required =
      this.reflector.getAllAndOverride(OrganizationRequirementMetadata, targets) ?? this.config.REQUIRE_ORGANIZATION;
    const selectedOrganization = selectOrganization(user.organizations, user.scopes, required);
    request.user = user.withSession({ selectedOrganization });
    if (user.isImpersonated) {
      const actors = user.actorChain.map((actor) => actor.id).join(', ');
      this.logger.log(`Impersonated request: subject=${user.sub} actors=${actors}`);
    }
    return true;
  }

  private async withUserInfo(user: AuthenticatedUser, token: string): Promise<AuthenticatedUser> {
    if (!user.scopes.some(isOrganizationScope)) return user;
    const userInfo = await this.cache.lookup('userinfo', token, () => this.oidc.getUserInfo(token), () => true);
    return user.withSession({ userInfo });
  }
}
