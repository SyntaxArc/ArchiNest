import { KeycloakResourceNotFoundError } from '@archinest/core';
import { adminCreate, adminGet, adminList } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { segment } from '../../internal/payload.js';
import { ClientScopesPort } from './client-scopes.port.js';
import type { ClientScopeAssignment, ClientScopeInput, KeycloakClientScope } from './client-scopes.types.js';

function at(scopeId: string): string {
  return `/client-scopes/${segment(scopeId)}`;
}

function ofClient(clientUuid: string, assignment: ClientScopeAssignment): string {
  return `/clients/${segment(clientUuid)}/${assignment}-client-scopes`;
}

export class ClientScopesAdapter extends ClientScopesPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  list(): Promise<KeycloakClientScope[]> {
    return adminList(this.connection, '/client-scopes');
  }

  get(scopeId: string): Promise<KeycloakClientScope> {
    return adminGet(this.connection, at(scopeId));
  }

  async getByName(name: string): Promise<KeycloakClientScope> {
    const scope = (await this.list()).find((candidate) => candidate.name === name);
    if (scope === undefined) throw new KeycloakResourceNotFoundError({ name });
    return scope;
  }

  create(input: ClientScopeInput): Promise<string> {
    return adminCreate(this.connection, '/client-scopes', { protocol: 'openid-connect', ...input });
  }

  async update(scopeId: string, input: Partial<ClientScopeInput>): Promise<void> {
    const current = await this.get(scopeId);
    await this.connection.admin('PUT', at(scopeId), { json: { ...current, ...input } });
  }

  async delete(scopeId: string): Promise<void> {
    await this.connection.admin('DELETE', at(scopeId));
  }

  listForClient(clientUuid: string, assignment: ClientScopeAssignment): Promise<KeycloakClientScope[]> {
    return adminList(this.connection, ofClient(clientUuid, assignment));
  }

  async addToClient(clientUuid: string, scopeId: string, assignment: ClientScopeAssignment): Promise<void> {
    await this.connection.admin('PUT', `${ofClient(clientUuid, assignment)}/${segment(scopeId)}`);
  }

  async removeFromClient(clientUuid: string, scopeId: string, assignment: ClientScopeAssignment): Promise<void> {
    await this.connection.admin('DELETE', `${ofClient(clientUuid, assignment)}/${segment(scopeId)}`);
  }

  listRealmDefaults(assignment: ClientScopeAssignment): Promise<KeycloakClientScope[]> {
    return adminList(this.connection, `/default-${assignment}-client-scopes`);
  }

  async addRealmDefault(scopeId: string, assignment: ClientScopeAssignment): Promise<void> {
    await this.connection.admin('PUT', `/default-${assignment}-client-scopes/${segment(scopeId)}`);
  }

  async removeRealmDefault(scopeId: string, assignment: ClientScopeAssignment): Promise<void> {
    await this.connection.admin('DELETE', `/default-${assignment}-client-scopes/${segment(scopeId)}`);
  }
}
