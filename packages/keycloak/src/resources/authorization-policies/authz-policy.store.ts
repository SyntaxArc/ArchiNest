import { randomUUID } from 'node:crypto';
import { KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import type { MockResourceServer } from '../../mocks/stores/authz-state.js';
import type { AuthzPolicy, AuthzPolicyProvider } from '../authorization/authorization.types.js';

export const PROVIDERS: readonly AuthzPolicyProvider[] = ['role', 'client', 'scope', 'resource'].map((type) => ({
  type,
  name: type,
}));

export function serverOf(store: MockStore, clientUuid: string): MockResourceServer {
  store.requireClient(clientUuid);
  return store.authz.of(clientUuid);
}

export function insertPolicy(server: MockResourceServer, policy: AuthzPolicy, skipExists = false): AuthzPolicy {
  if ([...server.policies.values()].some((candidate) => candidate.name === policy.name)) {
    if (skipExists) return { ...(policy.name === undefined ? {} : { name: policy.name }) };
    throw new KeycloakResourceExistsError({ name: policy.name });
  }
  const id: string = randomUUID();
  const created = { logic: 'POSITIVE', decisionStrategy: 'UNANIMOUS', ...structuredClone(policy), id };
  server.policies.set(id, created);
  return structuredClone(created);
}

export function requirePolicy(server: MockResourceServer, policyId: string): AuthzPolicy {
  const policy = server.policies.get(policyId);
  if (policy === undefined) throw new KeycloakResourceNotFoundError({ policyId });
  return policy;
}

export function namedLike(policies: AuthzPolicy[], name: string | number | boolean | undefined): AuthzPolicy[] {
  return name === undefined ? policies : policies.filter((policy) => policy.name?.includes(String(name)));
}

export function named(policies: AuthzPolicy[], name: string): AuthzPolicy {
  const found = policies.find((policy) => policy.name === name);
  if (found === undefined) throw new KeycloakResourceNotFoundError({ name });
  return found;
}
