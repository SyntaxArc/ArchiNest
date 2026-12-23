import type { UmaPolicy } from '../../protocols/uma/uma.types.js';
import type { AuthzPolicy, AuthzResource, AuthzScope, AuthzSettings } from '../../resources/authorization/authorization.types.js';

export interface MockResourceServer {
  umaPolicies: Map<string, UmaPolicy>;
  settings: AuthzSettings;
  resources: Map<string, AuthzResource>;
  scopes: Map<string, AuthzScope>;
  policies: Map<string, AuthzPolicy>;
}

export function isPermission(policy: AuthzPolicy): boolean {
  return policy.type === 'scope' || policy.type === 'resource';
}

export class AuthzState {
  private readonly servers = new Map<string, MockResourceServer>();

  clear(): void {
    this.servers.clear();
  }

  of(clientUuid: string): MockResourceServer {
    const existing = this.servers.get(clientUuid);
    if (existing !== undefined) return existing;
    const server: MockResourceServer = {
      settings: {
        allowRemoteResourceManagement: true,
        policyEnforcementMode: 'ENFORCING',
        decisionStrategy: 'UNANIMOUS',
      },
      resources: new Map(),
      scopes: new Map(),
      policies: new Map(),
      umaPolicies: new Map(),
    };
    this.servers.set(clientUuid, server);
    return server;
  }
}
