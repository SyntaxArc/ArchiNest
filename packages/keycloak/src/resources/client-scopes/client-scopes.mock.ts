import { randomUUID } from 'node:crypto';
import { KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import { ClientScopesPort } from './client-scopes.port.js';
import type { ClientScopeAssignment, ClientScopeInput, KeycloakClientScope } from './client-scopes.types.js';

export class ClientScopesMock extends ClientScopesPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async list(): Promise<KeycloakClientScope[]> {
    return [...this.store.scope.scopes.values()].map((scope) => ({ ...scope }));
  }

  async get(scopeId: string): Promise<KeycloakClientScope> {
    return { ...this.require(scopeId) };
  }

  async getByName(name: string): Promise<KeycloakClientScope> {
    const scope = [...this.store.scope.scopes.values()].find((candidate) => candidate.name === name);
    if (scope === undefined) throw new KeycloakResourceNotFoundError({ name });
    return { ...scope };
  }

  async create(input: ClientScopeInput): Promise<string> {
    if ([...this.store.scope.scopes.values()].some((scope) => scope.name === input.name)) {
      throw new KeycloakResourceExistsError({ name: input.name });
    }
    const id: string = randomUUID();
    this.store.scope.scopes.set(id, { protocol: 'openid-connect', ...input, id });
    return id;
  }

  async update(scopeId: string, input: Partial<ClientScopeInput>): Promise<void> {
    this.store.scope.scopes.set(scopeId, { ...this.require(scopeId), ...input, id: scopeId });
  }

  async delete(scopeId: string): Promise<void> {
    this.require(scopeId);
    this.store.scope.scopes.delete(scopeId);
    for (const set of this.store.scope.assignments.values()) set.delete(scopeId);
    this.store.scope.mappers.delete(`scope:${scopeId}`);
    this.store.scope.mappings.delete(`scope:${scopeId}`);
  }

  async listForClient(clientUuid: string, assignment: ClientScopeAssignment): Promise<KeycloakClientScope[]> {
    this.store.requireClient(clientUuid);
    return this.views(`${assignment}:${clientUuid}`);
  }

  async addToClient(clientUuid: string, scopeId: string, assignment: ClientScopeAssignment): Promise<void> {
    this.store.requireClient(clientUuid);
    this.require(scopeId);
    this.store.scope.assigned(`${assignment}:${clientUuid}`).add(scopeId);
  }

  async removeFromClient(clientUuid: string, scopeId: string, assignment: ClientScopeAssignment): Promise<void> {
    this.store.requireClient(clientUuid);
    this.require(scopeId);
    this.store.scope.assigned(`${assignment}:${clientUuid}`).delete(scopeId);
  }

  async listRealmDefaults(assignment: ClientScopeAssignment): Promise<KeycloakClientScope[]> {
    return this.views(`realm-${assignment}`);
  }

  async addRealmDefault(scopeId: string, assignment: ClientScopeAssignment): Promise<void> {
    this.require(scopeId);
    this.store.scope.assigned(`realm-${assignment}`).add(scopeId);
  }

  async removeRealmDefault(scopeId: string, assignment: ClientScopeAssignment): Promise<void> {
    this.require(scopeId);
    this.store.scope.assigned(`realm-${assignment}`).delete(scopeId);
  }

  private require(scopeId: string): KeycloakClientScope {
    const scope = this.store.scope.scopes.get(scopeId);
    if (scope === undefined) throw new KeycloakResourceNotFoundError({ scopeId });
    return scope;
  }

  private views(key: string): KeycloakClientScope[] {
    return [...this.store.scope.assigned(key)].map((id) => ({ ...this.require(id) }));
  }
}
