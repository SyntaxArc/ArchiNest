import { ConfigurationError, KeycloakInsufficientPermissionsError, selectOrganization } from '@archinest/core';
import type { AuthenticatedUser } from './authenticated-user.js';

export interface ResourceOwnerOptions {
  resourceType: string;
  param: string;
  adminRoles?: string[];
}

export interface ResourceOwnership {
  resourceId: string;
  resourceType?: string | undefined;
  adminRoles?: readonly string[] | undefined;
  clientId?: string | undefined;
}

export interface OrganizationContext {
  userInfo?: Readonly<Record<string, unknown>> | undefined;
  required?: boolean;
}

export function requireResourceOptions(options: ResourceOwnerOptions): ResourceOwnerOptions {
  if (!options.resourceType || !options.param) {
    throw new ConfigurationError({ reason: 'resourceType and param must be set together' });
  }
  return options;
}

export function assertResourceOwner(user: AuthenticatedUser, ownership: ResourceOwnership): void {
  const { resourceId, resourceType, adminRoles = [], clientId } = ownership;
  if (resourceId === user.sub || user.hasAnyRole(adminRoles, clientId)) return;
  throw new KeycloakInsufficientPermissionsError({
    resourceId,
    ...(resourceType === undefined ? {} : { resourceType }),
  });
}

export function withOrganizationContext(user: AuthenticatedUser, context: OrganizationContext = {}): AuthenticatedUser {
  const enriched = context.userInfo === undefined ? user : user.withSession({ userInfo: context.userInfo });
  const selectedOrganization = selectOrganization(enriched.organizations, enriched.scopes, context.required ?? false);
  return enriched.withSession({ selectedOrganization });
}
