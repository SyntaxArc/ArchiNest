import {
  InvalidArgumentError,
  KeycloakConfigSection,
  KeycloakInsufficientPermissionsError,
  KeycloakMissingTokenError,
} from '@archinest/core';
import { Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { OidcPort } from '../protocols/oidc/oidc.port.js';
import type { PermissionPair } from '../protocols/oidc/oidc.types.js';
import {
  AllRolesMetadata,
  AnyRolesMetadata,
  PermissionsMetadata,
  PublicMetadata,
  ResourceOwnerMetadata,
  ScopesMetadata,
} from './auth.decorators.js';
import type { AuthenticatedUser } from './authenticated-user.js';
import { KeycloakRemoteCache } from './remote-cache.js';
import { assertResourceOwner } from './resource-owner.js';
import type { ResourceOwnerOptions } from './resource-owner.js';
import { KeycloakTokenExtractor } from './token-extractor.js';
import type { KeycloakRequestLike } from './token-extractor.js';

interface RoleRequirements {
  anyRoles: string[];
  allRoles: string[];
  scopes: string[];
}

function assertRoles(user: AuthenticatedUser, required: RoleRequirements, clientId: string | undefined): void {
  const { anyRoles, allRoles, scopes } = required;
  const missing: Record<string, string[]> = {};
  if (anyRoles.length > 0 && !user.hasAnyRole(anyRoles, clientId)) missing['anyOfRoles'] = anyRoles;
  if (allRoles.length > 0 && !user.hasAllRoles(allRoles, clientId)) {
    missing['allOfRoles'] = allRoles.filter((role) => !user.hasRole(role, clientId));
  }
  if (scopes.length > 0 && !user.hasAllScopes(scopes)) {
    missing['scopes'] = scopes.filter((scope) => !user.hasScope(scope));
  }
  if (Object.keys(missing).length > 0) throw new KeycloakInsufficientPermissionsError({ missing });
}

function resourceIdOf(request: KeycloakRequestLike, options: ResourceOwnerOptions): string {
  const resourceId = request.params?.[options.param];
  if (resourceId === undefined || resourceId === '') throw new InvalidArgumentError({ argument: options.param });
  return resourceId;
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: KeycloakConfigSection,
    private readonly oidc: OidcPort,
    private readonly extractor: KeycloakTokenExtractor,
    private readonly cache: KeycloakRemoteCache,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride(PublicMetadata, targets) === true) return true;
    const required: RoleRequirements = {
      anyRoles: this.reflector.getAllAndOverride(AnyRolesMetadata, targets) ?? [],
      allRoles: this.reflector.getAllAndOverride(AllRolesMetadata, targets) ?? [],
      scopes: this.reflector.getAllAndOverride(ScopesMetadata, targets) ?? [],
    };
    const owner = this.reflector.getAllAndOverride(ResourceOwnerMetadata, targets);
    const permissions = this.reflector.getAllAndOverride(PermissionsMetadata, targets) ?? [];
    const checks = [required.anyRoles, required.allRoles, required.scopes, permissions];
    if (owner === undefined && checks.every((check) => check.length === 0)) return true;

    const request = context.switchToHttp().getRequest<KeycloakRequestLike>();
    const user = request.user;
    if (user === undefined) throw new KeycloakMissingTokenError();
    const clientId = this.config.CLIENT_ID === '' ? undefined : this.config.CLIENT_ID;
    if (owner !== undefined) assertResourceOwner(user, { ...owner, resourceId: resourceIdOf(request, owner), clientId });
    assertRoles(user, required, clientId);
    if (permissions.length > 0) await this.assertPermissions(request, permissions);
    return true;
  }

  private async assertPermissions(request: KeycloakRequestLike, permissions: PermissionPair[]): Promise<void> {
    const token = this.extractor.extract(request);
    if (token === undefined) throw new KeycloakMissingTokenError();
    const asked = permissions.map(([resource, scope]) => `${resource}#${scope}`);
    const granted = await this.cache.lookup(
      `permissions:${[...asked].sort().join(',')}`,
      token,
      () => this.oidc.checkPermissionsBatch(token, permissions),
      (pairs) => pairs.length > 0,
    );
    const names = new Set(granted.map(([resource, scope]) => `${resource}#${scope}`));
    const missing = asked.filter((name) => !names.has(name));
    if (missing.length > 0) throw new KeycloakInsufficientPermissionsError({ missing: { permissions: missing } });
  }
}
