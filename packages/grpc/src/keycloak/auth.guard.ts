import {
  InvalidArgumentError,
  isOrganizationScope,
  KeycloakConfigSection,
  KeycloakInsufficientPermissionsError,
  KeycloakInvalidTokenError,
  KeycloakMissingTokenError,
} from '@archinest/core';
import { assertResourceOwner, OidcPort, withOrganizationContext } from '@archinest/keycloak';
import type { AuthenticatedUser, KeycloakUserInfo, PermissionPair } from '@archinest/keycloak';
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
  private static readonly permissions = new TokenLookupCache<PermissionPair[]>();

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
    const verified = (await this.oidc.verifyToken(token)).withSession({ token });
    const info = await this.userInfoOf(verified, token);
    if (!UUID.test(info?.sub ?? verified.sub)) throw new KeycloakInvalidTokenError({ reason: 'invalid user UUID' });
    this.authorize(verified, resource, options);
    await this.assertPermissions(token, options.requiredPermissions ?? []);
    const required = options.requireOrganization ?? this.config?.TOKEN_VALIDATION.REQUIRE_ORGANIZATION ?? false;
    rememberAuthenticatedUser(call.call, withOrganizationContext(verified, { userInfo: info, required }));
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

  private async userInfoOf(user: AuthenticatedUser, token: string): Promise<KeycloakUserInfo | undefined> {
    const remote = this.config?.TOKEN_VALIDATION.IS_REMOTE_ENABLED ?? true;
    if (!remote && !user.scopes.some(isOrganizationScope)) return undefined;
    return GrpcKeycloakAuthGuard.userInfo.lookup(token, this.cacheTtl, () => this.oidc.getUserInfo(token));
  }

  private get cacheTtl(): number {
    return this.config?.REMOTE_CACHE_TTL_SECONDS ?? 0;
  }

  private authorize(user: AuthenticatedUser, resource: string | undefined, options: GrpcAuthOptions): void {
    const clientId = this.config?.CLIENT_ID === '' ? undefined : this.config?.CLIENT_ID;
    const { adminRoles, resourceType } = options;
    if (resource !== undefined) assertResourceOwner(user, { resourceId: resource, resourceType, adminRoles, clientId });
    const roles = options.requiredRoles ?? [];
    if (roles.length === 0) return;
    const allowed =
      options.allRolesRequired === true ? user.hasAllRoles(roles, clientId) : user.hasAnyRole(roles, clientId);
    if (!allowed) throw new KeycloakInsufficientPermissionsError({ requiredRoles: [...roles] });
  }

  private async assertPermissions(token: string, permissions: readonly PermissionPair[]): Promise<void> {
    if (permissions.length === 0) return;
    const asked = permissions.map(([resource, scope]) => `${resource}#${scope}`);
    const granted = await GrpcKeycloakAuthGuard.permissions.lookup(
      `${[...asked].sort().join(',')}\n${token}`,
      this.cacheTtl,
      () => this.oidc.checkPermissionsBatch(token, permissions),
      (pairs) => pairs.length > 0,
    );
    const names = new Set(granted.map(([resource, scope]) => `${resource}#${scope}`));
    const missing = asked.filter((name) => !names.has(name));
    if (missing.length > 0) throw new KeycloakInsufficientPermissionsError({ missing: { permissions: missing } });
  }
}
