import { KeycloakMissingTokenError } from '@archinest/core';
import type { AuthenticatedUser } from '@archinest/keycloak';
import { applyDecorators, createParamDecorator, UseGuards } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { GrpcKeycloakAuthGuard } from './auth.guard.js';
import { GrpcAuthMetadata } from './auth.metadata.js';
import type { GrpcAuthOptions } from './auth.metadata.js';
import { authenticatedUserOf } from './caller.js';

export function GrpcKeycloakAuth(options: GrpcAuthOptions = {}): MethodDecorator & ClassDecorator {
  return applyDecorators(GrpcAuthMetadata(options), UseGuards(GrpcKeycloakAuthGuard));
}

export const GrpcCurrentUser: (property?: keyof AuthenticatedUser) => ParameterDecorator = createParamDecorator(
  (property: keyof AuthenticatedUser | undefined, context: ExecutionContext): unknown => {
    const user = authenticatedUserOf(context.getArgByIndex<object>(2));
    if (user === undefined) throw new KeycloakMissingTokenError();
    return property === undefined ? user : user[property];
  },
);

