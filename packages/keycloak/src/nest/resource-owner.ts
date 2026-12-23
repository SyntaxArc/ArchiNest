import { ConfigurationError, InvalidArgumentError, KeycloakInsufficientPermissionsError } from '@archinest/core';
import type { AuthenticatedUser } from './authenticated-user.js';

export interface ResourceOwnerOptions {
  resourceType: string;
  param: string;
  adminRoles?: string[];
}

export function requireResourceOptions(options: ResourceOwnerOptions): ResourceOwnerOptions {
  if (!options.resourceType || !options.param) {
    throw new ConfigurationError({ reason: 'resourceType and param must be set together' });
  }
  return options;
}

export function assertResourceOwner(
  user: AuthenticatedUser,
  params: Readonly<Record<string, string | undefined>>,
  options: ResourceOwnerOptions,
  clientId: string | undefined,
): void {
  const resourceId = params[options.param];
  if (resourceId === undefined || resourceId === '') {
    throw new InvalidArgumentError({ argument: options.param });
  }
  if (resourceId === user.sub || user.hasAnyRole(options.adminRoles ?? [], clientId)) return;
  throw new KeycloakInsufficientPermissionsError({ resourceId, resourceType: options.resourceType });
}
