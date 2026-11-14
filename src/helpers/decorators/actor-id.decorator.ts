import { createParamDecorator } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { UnauthenticatedError } from '@archinest/core';

export const ACTOR_HEADER = 'x-actor-id';

interface HeaderCarrier {
  headers: Record<string, string | string[] | undefined>;
}

export const ActorId = createParamDecorator((_data: unknown, context: ExecutionContext): string => {
  const value = context.switchToHttp().getRequest<HeaderCarrier>().headers[ACTOR_HEADER];
  const actorId = Array.isArray(value) ? value[0] : value;
  if (actorId === undefined || actorId.trim() === '') {
    throw new UnauthenticatedError({ header: ACTOR_HEADER });
  }
  return actorId;
});
