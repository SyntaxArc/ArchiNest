import { createParamDecorator } from '@nestjs/common';
import type { CustomDecorator, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedUser } from './authenticated-user.js';
import { KeycloakMissingTokenError } from './keycloak.errors.js';
import type { KeycloakRequestLike } from './token-extractor.js';

export const PublicMetadata = Reflector.createDecorator<boolean>();
export const AnyRolesMetadata = Reflector.createDecorator<string[]>();
export const AllRolesMetadata = Reflector.createDecorator<string[]>();
export const ScopesMetadata = Reflector.createDecorator<string[]>();

export const Public = (): CustomDecorator => PublicMetadata(true);
export const Roles = (...roles: string[]): CustomDecorator => AnyRolesMetadata(roles);
export const AllRoles = (...roles: string[]): CustomDecorator => AllRolesMetadata(roles);
export const Scopes = (...scopes: string[]): CustomDecorator => ScopesMetadata(scopes);

export const CurrentUser: (property?: keyof AuthenticatedUser) => ParameterDecorator = createParamDecorator(
  (property: keyof AuthenticatedUser | undefined, context: ExecutionContext): unknown => {
    const request = context.switchToHttp().getRequest<KeycloakRequestLike>();
    const user = request.user;
    if (user === undefined) throw new KeycloakMissingTokenError();
    return property === undefined ? user : user[property];
  },
);
