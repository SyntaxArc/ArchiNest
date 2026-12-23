import type { AuthenticatedUser } from '@archinest/keycloak';

const callers = new WeakMap<object, AuthenticatedUser>();

export function rememberAuthenticatedUser(call: object, user: AuthenticatedUser): void {
  callers.set(call, user);
}

export function authenticatedUserOf(call: object): AuthenticatedUser | undefined {
  return callers.get(call);
}
