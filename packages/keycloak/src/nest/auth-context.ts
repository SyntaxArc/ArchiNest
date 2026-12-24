import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import type { Actor, Owner } from '@archinest/core';
import type { Observable } from 'rxjs';
import type { AuthenticatedUser } from './authenticated-user.js';
import { authenticatedActor, authenticatedOwner } from './ownership.js';

const storage = new AsyncLocalStorage<AuthenticatedUser | undefined>();
const callers = new WeakMap<object, AuthenticatedUser>();

export class AuthContextManager {
  static get(): AuthenticatedUser | undefined {
    return storage.getStore();
  }

  static set(user: AuthenticatedUser): void {
    storage.enterWith(user);
  }

  static clear(): void {
    storage.enterWith(undefined);
  }
}

export function rememberCaller(call: object, user: AuthenticatedUser): void {
  callers.set(call, user);
}

export function callerOf(call: object): AuthenticatedUser | undefined {
  return callers.get(call);
}

function callOf(context: ExecutionContext): unknown {
  return context.getType() === 'http' ? context.switchToHttp().getRequest<unknown>() : context.getArgByIndex<unknown>(2);
}

@Injectable()
export class AuthContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const call = callOf(context);
    const user = typeof call === 'object' && call !== null ? callerOf(call) : undefined;
    return storage.run(user, () => next.handle());
  }
}

export function getAuthenticatedOwner(): Owner {
  return authenticatedOwner(AuthContextManager.get());
}

export function getAuthenticatedActor(): Actor {
  return authenticatedActor(AuthContextManager.get());
}

export function getAuthenticatedActorAndOwner(): [Actor, Owner] {
  return [getAuthenticatedActor(), getAuthenticatedOwner()];
}
