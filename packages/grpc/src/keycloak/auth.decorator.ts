import { KeycloakMissingTokenError } from '@archinest/core';
import type { Actor, Owner } from '@archinest/core';
import { authenticatedActor, authenticatedOwner } from '@archinest/keycloak';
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

function callerOf(context: ExecutionContext): AuthenticatedUser | undefined {
  return authenticatedUserOf(context.getArgByIndex<object>(2));
}

export const GrpcCurrentUser: (property?: keyof AuthenticatedUser) => ParameterDecorator = createParamDecorator(
  (property: keyof AuthenticatedUser | undefined, context: ExecutionContext): unknown => {
    const user = callerOf(context);
    if (user === undefined) throw new KeycloakMissingTokenError();
    return property === undefined ? user : user[property];
  },
);

export const GrpcCurrentActor: () => ParameterDecorator = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Actor => authenticatedActor(callerOf(context)),
);

export const GrpcCurrentOwner: () => ParameterDecorator = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Owner => authenticatedOwner(callerOf(context)),
);
