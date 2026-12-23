import {
  InvalidArgumentError,
  KeycloakConfigSection,
  KeycloakInsufficientPermissionsError,
  KeycloakInvalidTokenError,
  KeycloakMissingTokenError,
} from '@archinest/core';
import { OidcPort } from '@archinest/keycloak';
import type { AuthenticatedUser, KeycloakUserInfo } from '@archinest/keycloak';
import { Injectable, Optional } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { grpcCallOf } from '../common/call.js';
import { GrpcAuthMetadata } from './auth.metadata.js';
import type { GrpcAuthOptions } from './auth.metadata.js';
import { rememberAuthenticatedUser } from './caller.js';
import { extractGrpcToken } from './token.js';
import { TokenLookupCache } from './userinfo-cache.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class GrpcKeycloakAuthGuard implements CanActivate {
  private static readonly userInfo = new TokenLookupCache<KeycloakUserInfo>();

  constructor(
    private readonly reflector: Reflector,
    private readonly oidc: OidcPort,
    @Optional() private readonly config?: KeycloakConfigSection,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'rpc') return true;
    const options = this.reflector.getAllAndOverride(GrpcAuthMetadata, [context.getHandler(), context.getClass()]) ?? {};
    const call = grpcCallOf(context);
    const token = extractGrpcToken(call.metadata);
    if (token === undefined) throw new KeycloakMissingTokenError();
    const resource = this.resourceOf(call.data, options.resourceAttributeName);
    const user = await this.oidc.verifyToken(token);
    const info = await GrpcKeycloakAuthGuard.userInfo.lookup(token, this.config?.REMOTE_CACHE_TTL_SECONDS ?? 0, () =>
      this.oidc.getUserInfo(token),
    );
    if (!UUID.test(info.sub)) throw new KeycloakInvalidTokenError({ reason: 'invalid user UUID' });
    this.authorize(user, info.sub, resource, options);
    rememberAuthenticatedUser(call.call, user);
    return true;
  }

  private resourceOf(data: unknown, attribute: string | undefined): string | undefined {
    if (attribute === undefined) return undefined;
    const value = (data as Record<string, unknown> | null)?.[attribute];
    if (typeof value !== 'string' || value === '') {
      throw new InvalidArgumentError({ argumentName: attribute });
    }
    return value;
  }

  private authorize(user: AuthenticatedUser, subject: string, resource: string | undefined, options: GrpcAuthOptions): void {
    const clientId = this.config?.CLIENT_ID === '' ? undefined : this.config?.CLIENT_ID;
    if (resource !== undefined && subject !== resource && !user.hasAnyRole(options.adminRoles ?? [], clientId)) {
      throw new KeycloakInsufficientPermissionsError({ resourceId: resource });
    }
    const roles = options.requiredRoles ?? [];
    if (roles.length === 0) return;
    const allowed =
      options.allRolesRequired === true ? user.hasAllRoles(roles, clientId) : user.hasAnyRole(roles, clientId);
    if (!allowed) throw new KeycloakInsufficientPermissionsError({ requiredRoles: [...roles] });
  }
}
