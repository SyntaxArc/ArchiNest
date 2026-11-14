import { Injectable, Optional } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  AllRolesMetadata,
  AnyRolesMetadata,
  PublicMetadata,
  ScopesMetadata,
} from './keycloak.decorators.js';
import { KeycloakInsufficientPermissionsError, KeycloakMissingTokenError } from './keycloak.errors.js';
import { KeycloakConfigSection } from './keycloak.section.js';
import type { KeycloakRequestLike } from './token-extractor.js';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Optional() private readonly config?: KeycloakConfigSection,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride(PublicMetadata, targets) === true) return true;
    const anyRoles = this.reflector.getAllAndOverride(AnyRolesMetadata, targets) ?? [];
    const allRoles = this.reflector.getAllAndOverride(AllRolesMetadata, targets) ?? [];
    const scopes = this.reflector.getAllAndOverride(ScopesMetadata, targets) ?? [];
    if (anyRoles.length === 0 && allRoles.length === 0 && scopes.length === 0) return true;

    const user = context.switchToHttp().getRequest<KeycloakRequestLike>().user;
    if (user === undefined) throw new KeycloakMissingTokenError();
    const clientId = this.config?.CLIENT_ID === '' ? undefined : this.config?.CLIENT_ID;

    const missing: Record<string, string[]> = {};
    if (anyRoles.length > 0 && !user.hasAnyRole(anyRoles, clientId)) missing['anyOfRoles'] = anyRoles;
    if (allRoles.length > 0 && !user.hasAllRoles(allRoles, clientId)) {
      missing['allOfRoles'] = allRoles.filter((role) => !user.hasRole(role, clientId));
    }
    if (scopes.length > 0 && !user.hasAllScopes(scopes)) {
      missing['scopes'] = scopes.filter((scope) => !user.hasScope(scope));
    }
    if (Object.keys(missing).length > 0) throw new KeycloakInsufficientPermissionsError({ missing });
    return true;
  }
}
