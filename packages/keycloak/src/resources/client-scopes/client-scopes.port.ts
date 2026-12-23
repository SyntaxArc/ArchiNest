import type { ClientScopeAssignment, ClientScopeInput, KeycloakClientScope } from './client-scopes.types.js';

export abstract class ClientScopesPort {
  abstract list(): Promise<KeycloakClientScope[]>;
  abstract get(scopeId: string): Promise<KeycloakClientScope>;
  abstract getByName(name: string): Promise<KeycloakClientScope>;
  abstract create(input: ClientScopeInput): Promise<string>;
  abstract update(scopeId: string, input: Partial<ClientScopeInput>): Promise<void>;
  abstract delete(scopeId: string): Promise<void>;
  abstract listForClient(clientUuid: string, assignment: ClientScopeAssignment): Promise<KeycloakClientScope[]>;
  abstract addToClient(clientUuid: string, scopeId: string, assignment: ClientScopeAssignment): Promise<void>;
  abstract removeFromClient(clientUuid: string, scopeId: string, assignment: ClientScopeAssignment): Promise<void>;
  abstract listRealmDefaults(assignment: ClientScopeAssignment): Promise<KeycloakClientScope[]>;
  abstract addRealmDefault(scopeId: string, assignment: ClientScopeAssignment): Promise<void>;
  abstract removeRealmDefault(scopeId: string, assignment: ClientScopeAssignment): Promise<void>;
}
