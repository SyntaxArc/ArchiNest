import { randomUUID } from 'node:crypto';
import { KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import type { MockTokens } from '../../mocks/mock-tokens.js';
import { grantsFor, isAsked } from '../../mocks/stores/authz-evaluate.js';
import type { MockResourceServer } from '../../mocks/stores/authz-state.js';
import { UmaPort } from './uma.port.js';
import { toUmaResource } from './uma-resource.mock.js';
import type {
  UmaPermission,
  UmaPolicy,
  UmaPolicyFilter,
  UmaResource,
  UmaResourceFilter,
  UmaResourceInput,
  UmaTicket,
} from './uma.types.js';

export class UmaMock extends UmaPort {
  constructor(
    private readonly store: MockStore,
    private readonly tokens: MockTokens,
  ) {
    super();
  }

  async createResource(input: UmaResourceInput): Promise<UmaResource> {
    const server = this.server();
    if ([...server.resources.values()].some((resource) => resource.name === input.name)) {
      throw new KeycloakResourceExistsError({ name: input.name });
    }
    const id: string = randomUUID();
    const owner = { id: this.clientUuid(), name: this.store.clientId };
    server.resources.set(id, toUmaResource(server, id, owner, input));
    return this.getResource(id);
  }

  async getResource(resourceId: string): Promise<UmaResource> {
    const resource = structuredClone(this.require(resourceId));
    return { ...resource, ...(resource.scopes === undefined ? {} : { resource_scopes: resource.scopes }) } as UmaResource;
  }

  async updateResource(resourceId: string, input: UmaResourceInput): Promise<void> {
    const current = this.require(resourceId);
    const owner = current.owner as { id: string; name: string };
    const server = this.server();
    server.resources.set(resourceId, { ...current, ...toUmaResource(server, resourceId, owner, input) });
  }

  async deleteResource(resourceId: string): Promise<void> {
    this.require(resourceId);
    this.server().resources.delete(resourceId);
  }

  async listResources(): Promise<UmaResource[]> {
    return Promise.all((await this.listResourceIds()).map((id) => this.getResource(id)));
  }

  async listResourceIds(filter: UmaResourceFilter = {}): Promise<string[]> {
    const { name, exactName, type, first = 0, max = -1 } = filter;
    const ids = [...this.server().resources.values()]
      .filter((resource) => name === undefined || (exactName ? resource.name === name : resource.name?.includes(name)))
      .filter((resource) => type === undefined || resource.type === type)
      .map((resource) => resource._id ?? '');
    return ids.slice(first, max < 0 ? undefined : first + max);
  }

  async createPolicy(resourceId: string, policy: UmaPolicy): Promise<UmaPolicy> {
    this.require(resourceId);
    const id: string = randomUUID();
    const created: UmaPolicy = { type: 'uma', logic: 'POSITIVE', ...structuredClone(policy), id, owner: this.clientUuid() };
    this.save(id, resourceId, created);
    return structuredClone(created);
  }

  async updatePolicy(policyId: string, policy: UmaPolicy): Promise<void> {
    const server = this.server();
    const current = this.requirePolicy(policyId);
    const resourceId = server.policies.get(policyId)?.resources?.[0] ?? '';
    this.save(policyId, resourceId, { ...current, ...structuredClone(policy), id: policyId });
  }

  async deletePolicy(policyId: string): Promise<void> {
    this.requirePolicy(policyId);
    const server = this.server();
    server.umaPolicies.delete(policyId);
    server.policies.delete(policyId);
  }

  async queryPolicies(filter: UmaPolicyFilter = {}): Promise<UmaPolicy[]> {
    const server = this.server();
    const found = [...server.umaPolicies.values()]
      .filter((policy) => filter.name === undefined || policy.name === filter.name)
      .filter((policy) => filter.scope === undefined || policy.scopes?.includes(filter.scope))
      .filter((policy) => {
        const resources = server.policies.get(policy.id ?? '')?.resources ?? [];
        return filter.resource === undefined || resources.includes(filter.resource);
      });
    return structuredClone(found);
  }

  async createPermissionTicket(permissions: readonly UmaPermission[]): Promise<UmaTicket> {
    const names = [...this.server().resources.values()].map((resource) => resource.name);
    for (const { resource } of permissions) {
      if (resource !== undefined && !names.includes(resource)) throw new KeycloakResourceNotFoundError({ resource });
    }
    return { ticket: randomUUID() };
  }

  async permissionsCheck(accessToken: string, permissions: readonly UmaPermission[]): Promise<boolean> {
    if (permissions.length === 0) return true;
    const claims = await this.tokens.verifier.verify(accessToken);
    const granted = grantsFor(this.store, this.store.clientId, String(claims.sub));
    return permissions.every((wanted) => isAsked(granted, wanted));
  }

  private save(policyId: string, resourceId: string, policy: UmaPolicy): void {
    const server = this.server();
    const scopeIds = (policy.scopes ?? []).flatMap(
      (name) => [...server.scopes.values()].find((scope) => scope.name === name)?.id ?? [],
    );
    server.umaPolicies.set(policyId, policy);
    server.policies.set(policyId, {
      id: policyId,
      ...(policy.name === undefined ? {} : { name: policy.name }),
      type: 'uma',
      resources: [resourceId],
      scopes: scopeIds,
      roles: (policy.roles ?? []).map((role) => ({ id: this.store.realmRoles.get(role)?.id ?? role })),
    });
  }

  private require(resourceId: string) {
    const resource = this.server().resources.get(resourceId);
    if (resource === undefined) throw new KeycloakResourceNotFoundError({ resourceId });
    return resource;
  }

  private requirePolicy(policyId: string): UmaPolicy {
    const policy = this.server().umaPolicies.get(policyId);
    if (policy === undefined) throw new KeycloakResourceNotFoundError({ policyId });
    return policy;
  }

  private clientUuid(): string {
    return this.store.clientByClientId(this.store.clientId).representation.id;
  }

  private server(): MockResourceServer {
    return this.store.authz.of(this.clientUuid());
  }
}
