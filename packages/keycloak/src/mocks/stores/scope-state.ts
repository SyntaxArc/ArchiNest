import type { KeycloakClientScope } from '../../resources/client-scopes/client-scopes.types.js';
import type { KeycloakProtocolMapper } from '../../resources/protocol-mappers/protocol-mappers.types.js';

export interface MockScopeMappings {
  realmRoles: Set<string>;
  clientRoles: Map<string, Set<string>>;
}

export class ScopeState {
  readonly scopes = new Map<string, KeycloakClientScope>();
  readonly assignments = new Map<string, Set<string>>();
  readonly mappers = new Map<string, Map<string, KeycloakProtocolMapper>>();
  readonly mappings = new Map<string, MockScopeMappings>();

  clear(): void {
    this.scopes.clear();
    this.assignments.clear();
    this.mappers.clear();
    this.mappings.clear();
  }

  assigned(key: string): Set<string> {
    const set = this.assignments.get(key) ?? new Set<string>();
    this.assignments.set(key, set);
    return set;
  }

  mappersOf(key: string): Map<string, KeycloakProtocolMapper> {
    const map = this.mappers.get(key) ?? new Map<string, KeycloakProtocolMapper>();
    this.mappers.set(key, map);
    return map;
  }

  mappingsOf(key: string): MockScopeMappings {
    const mappings = this.mappings.get(key) ?? { realmRoles: new Set<string>(), clientRoles: new Map<string, Set<string>>() };
    this.mappings.set(key, mappings);
    return mappings;
  }
}
