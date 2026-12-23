import { randomUUID } from 'node:crypto';
import { KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import type { MockResourceServer } from '../../mocks/stores/authz-state.js';
import { isPermission } from '../../mocks/stores/authz-state.js';
import type { AuthzPolicy, AuthzQuery, AuthzResource, AuthzScope } from '../authorization/authorization.types.js';
import { AuthzScopesPort } from './authz-scopes.port.js';

export class AuthzScopesMock extends AuthzScopesPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async create(clientUuid: string, scope: AuthzScope): Promise<AuthzScope> {
    const server = this.server(clientUuid);
    if ([...server.scopes.values()].some((candidate) => candidate.name === scope.name)) {
      throw new KeycloakResourceExistsError({ name: scope.name });
    }
    const id: string = randomUUID();
    server.scopes.set(id, { ...scope, id });
    return { ...scope, id };
  }

  async list(clientUuid: string): Promise<AuthzScope[]> {
    return structuredClone([...this.server(clientUuid).scopes.values()]);
  }

  async listFiltered(clientUuid: string, query: AuthzQuery): Promise<AuthzScope[]> {
    const all = await this.list(clientUuid);
    const name = query['name'];
    return name === undefined ? all : all.filter((scope) => scope.name?.includes(String(name)));
  }

  async search(clientUuid: string, name: string): Promise<AuthzScope> {
    const found = (await this.list(clientUuid)).find((scope) => scope.name === name);
    if (found === undefined) throw new KeycloakResourceNotFoundError({ name });
    return found;
  }

  async get(clientUuid: string, scopeId: string): Promise<AuthzScope> {
    return { ...this.require(clientUuid, scopeId) };
  }

  async update(clientUuid: string, scopeId: string, scope: AuthzScope): Promise<void> {
    const current = this.require(clientUuid, scopeId);
    this.server(clientUuid).scopes.set(scopeId, { ...current, ...scope, id: scopeId });
  }

  async delete(clientUuid: string, scopeId: string): Promise<void> {
    this.require(clientUuid, scopeId);
    const server = this.server(clientUuid);
    server.scopes.delete(scopeId);
    for (const resource of server.resources.values()) {
      resource.scopes = (resource.scopes ?? []).filter((scope) => scope.id !== scopeId);
    }
  }

  async listPermissions(clientUuid: string, scopeId: string): Promise<AuthzPolicy[]> {
    this.require(clientUuid, scopeId);
    const policies = [...this.server(clientUuid).policies.values()];
    return structuredClone(policies.filter((policy) => isPermission(policy) && (policy.scopes ?? []).includes(scopeId)));
  }

  async listResources(clientUuid: string, scopeId: string): Promise<AuthzResource[]> {
    this.require(clientUuid, scopeId);
    const resources = [...this.server(clientUuid).resources.values()];
    return structuredClone(resources.filter((resource) => resource.scopes?.some((scope) => scope.id === scopeId)));
  }

  private require(clientUuid: string, scopeId: string): AuthzScope {
    const scope = this.server(clientUuid).scopes.get(scopeId);
    if (scope === undefined) throw new KeycloakResourceNotFoundError({ scopeId });
    return scope;
  }

  private server(clientUuid: string): MockResourceServer {
    this.store.requireClient(clientUuid);
    return this.store.authz.of(clientUuid);
  }
}
