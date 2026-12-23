import type { AuthzPolicy, AuthzResource } from '../../resources/authorization/authorization.types.js';
import type { MockStore } from '../mock-store.js';
import { isPermission } from './authz-state.js';
import type { MockResourceServer } from './authz-state.js';

export interface AuthzSubject {
  userId?: string;
  clientUuid?: string;
  roleIds: ReadonlySet<string>;
}

export interface GrantedPermission {
  rsid: string;
  rsname: string;
  scopes: string[];
}

export function subjectOf(store: MockStore, userId: string | undefined, clientUuid: string, extraRoleIds: string[] = []): AuthzSubject {
  const user = userId === undefined ? undefined : store.users.get(userId);
  const names = user === undefined ? [] : store.effectiveRealmRoles(user);
  const roleIds = names.flatMap((name) => store.realmRoles.get(name)?.id ?? []);
  return { clientUuid, roleIds: new Set([...roleIds, ...extraRoleIds]), ...(userId === undefined ? {} : { userId }) };
}

export function grantsFor(store: MockStore, clientId: string, userId: string): GrantedPermission[] {
  const uuid = store.clientByClientId(clientId).representation.id;
  return grantedPermissions(store.authz.of(uuid), subjectOf(store, userId, uuid));
}

export function isAsked(granted: GrantedPermission[], wanted: { resource?: string; scope?: string }): boolean {
  return granted.some(
    (permission) =>
      (wanted.resource === undefined || permission.rsname === wanted.resource || permission.rsid === wanted.resource) &&
      (wanted.scope === undefined || permission.scopes.includes(wanted.scope)),
  );
}

function decide(strategy: string | undefined, votes: boolean[]): boolean {
  if (votes.length === 0) return false;
  if (strategy === 'AFFIRMATIVE') return votes.includes(true);
  if (strategy === 'CONSENSUS') return votes.filter(Boolean).length * 2 > votes.length;
  return !votes.includes(false);
}

function passes(server: MockResourceServer, policy: AuthzPolicy, subject: AuthzSubject): boolean {
  let granted = false;
  if (policy.type === 'role') {
    const roles = policy.roles ?? [];
    const held = (id: string | undefined): boolean => id !== undefined && subject.roleIds.has(id);
    granted = roles.some((role) => held(role.id)) && roles.every((role) => role.required !== true || held(role.id));
  }
  if (policy.type === 'client') {
    granted = subject.clientUuid !== undefined && (policy.clients ?? []).includes(subject.clientUuid);
  }
  if (policy.type === 'uma') granted = umaGrants(policy, subject);
  return policy.logic === 'NEGATIVE' ? !granted : granted;
}

function umaGrants(policy: AuthzPolicy, subject: AuthzSubject): boolean {
  return (policy.roles ?? []).some((role) => role.id !== undefined && subject.roleIds.has(role.id));
}

function permissionGrants(server: MockResourceServer, permission: AuthzPolicy, subject: AuthzSubject): boolean {
  if (permission.type === 'uma') return passes(server, permission, subject);
  const votes = (permission.policies ?? []).flatMap((id) => {
    const policy = server.policies.get(id);
    return policy === undefined ? [] : [passes(server, policy, subject)];
  });
  return decide(permission.decisionStrategy, votes);
}

export function permissionsFor(server: MockResourceServer, resourceId: string, scopeId: string | undefined): AuthzPolicy[] {
  return [...server.policies.values()].filter((policy) => {
    if (!isPermission(policy) && policy.type !== 'uma') return false;
    if (!(policy.resources ?? []).includes(resourceId)) return false;
    return scopeId === undefined || policy.type === 'resource' || (policy.scopes ?? []).includes(scopeId);
  });
}

export function grantsScope(
  server: MockResourceServer,
  resource: AuthzResource,
  scopeId: string | undefined,
  subject: AuthzSubject,
): boolean {
  const applicable = permissionsFor(server, resource._id ?? '', scopeId);
  return decide(
    server.settings.decisionStrategy,
    applicable.map((permission) => permissionGrants(server, permission, subject)),
  );
}

export function grantedPermissions(server: MockResourceServer, subject: AuthzSubject): GrantedPermission[] {
  return [...server.resources.values()].flatMap((resource) => {
    const declared = resource.scopes ?? [];
    const scopes = declared.filter((scope) => grantsScope(server, resource, scope.id, subject)).map((scope) => scope.name ?? '');
    const granted = declared.length === 0 ? grantsScope(server, resource, undefined, subject) : scopes.length > 0;
    return granted ? [{ rsid: resource._id ?? '', rsname: resource.name ?? '', scopes }] : [];
  });
}
