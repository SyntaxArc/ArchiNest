import {
  isOrganizationScope,
  KeycloakConfigSection,
  KeycloakInvalidTokenError,
  KeycloakMissingTokenError,
  PublicMetadata,
} from '@archinest/core';
import { Injectable, Logger } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { OidcPort } from '../protocols/oidc/oidc.port.js';
import type { KeycloakUserInfo } from '../protocols/oidc/oidc.types.js';
import { rememberCaller } from './auth-context.js';
import { OrganizationRequirementMetadata } from './auth.decorators.js';
import type { AuthenticatedUser } from './authenticated-user.js';
import { KeycloakRemoteCache } from './remote-cache.js';
import { withOrganizationContext } from './resource-owner.js';
import { KeycloakTokenExtractor } from './token-extractor.js';
import type { KeycloakRequestLike } from './token-extractor.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    if (!UUID.test(verified.sub)) throw new KeycloakInvalidTokenError({ reason: 'invalid user UUID' });
    const required =
      this.reflector.getAllAndOverride(OrganizationRequirementMetadata, targets) ??
      this.config.TOKEN_VALIDATION.REQUIRE_ORGANIZATION;
    const user = withOrganizationContext(verified, { userInfo: await this.userInfoOf(verified, token), required });
    request.user = user;
    rememberCaller(request, user);
    if (user.isImpersonated) {
      const actors = user.actorChain.map((actor) => actor.id).join(', ');
      this.logger.log(`Impersonated request: subject=${user.sub} actors=${actors}`);
    }
    return true;
  }

  private async userInfoOf(user: AuthenticatedUser, token: string): Promise<KeycloakUserInfo | undefined> {
    if (!this.config.TOKEN_VALIDATION.IS_REMOTE_ENABLED && !user.scopes.some(isOrganizationScope)) return undefined;
    return this.cache.lookup('userinfo', token, () => this.oidc.getUserInfo(token), () => true);
  }
}
