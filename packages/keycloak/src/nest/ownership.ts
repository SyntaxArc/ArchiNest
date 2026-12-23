import { ActorType, KeycloakMissingTokenError, resolveOwner } from '@archinest/core';
import type { Actor, Owner } from '@archinest/core';
import { createParamDecorator } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { AuthenticatedUser } from './authenticated-user.js';
import type { KeycloakRequestLike } from './token-extractor.js';

export function authenticatedActor(user: AuthenticatedUser | undefined): Actor {
  if (user === undefined) throw new KeycloakMissingTokenError();
  return user.currentActor ?? { id: user.sub, type: ActorType.User };
}

export function authenticatedOwner(user: AuthenticatedUser | undefined): Owner {
  if (user === undefined) throw new KeycloakMissingTokenError();
  return resolveOwner(user);
}

function requestUser(context: ExecutionContext): AuthenticatedUser | undefined {
  return context.switchToHttp().getRequest<KeycloakRequestLike>().user;
}

export const CurrentActor: () => ParameterDecorator = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Actor => authenticatedActor(requestUser(context)),
);

export const CurrentOwner: () => ParameterDecorator = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Owner => authenticatedOwner(requestUser(context)),
);
