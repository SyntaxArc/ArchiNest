import type { MockStore } from '../../mocks/mock-store.js';
import { isPermission } from '../../mocks/stores/authz-state.js';
import type { AuthzPolicy, AuthzPolicyProvider, AuthzQuery } from '../authorization/authorization.types.js';
import { AuthzPermissionsPort } from './authz-permissions.port.js';
import { PROVIDERS, insertPolicy, named, namedLike, requirePolicy, serverOf } from './authz-policy.store.js';

export class AuthzPermissionsMock extends AuthzPermissionsPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async createResourceBased(clientUuid: string, permission: AuthzPolicy, skipExists?: boolean): Promise<AuthzPolicy> {
    return insertPolicy(serverOf(this.store, clientUuid), { type: 'resource', ...permission }, skipExists);
  }

  async createScopeBased(clientUuid: string, permission: AuthzPolicy): Promise<AuthzPolicy> {
    return insertPolicy(serverOf(this.store, clientUuid), { type: 'scope', ...permission });
  }

  async list(clientUuid: string): Promise<AuthzPolicy[]> {
    return structuredClone([...serverOf(this.store, clientUuid).policies.values()].filter(isPermission));
  }

  async listFiltered(clientUuid: string, query: AuthzQuery): Promise<AuthzPolicy[]> {
    return namedLike(await this.list(clientUuid), query['name']);
  }

  async search(clientUuid: string, name: string): Promise<AuthzPolicy> {
    return named(await this.list(clientUuid), name);
  }

  async getScopeBased(clientUuid: string, permissionId: string): Promise<AuthzPolicy> {
    return structuredClone(requirePolicy(serverOf(this.store, clientUuid), permissionId));
  }

  async updateScopeBased(clientUuid: string, permissionId: string, permission: AuthzPolicy): Promise<void> {
    this.merge(clientUuid, permissionId, permission);
  }

  async updateResourceBased(clientUuid: string, permissionId: string, permission: AuthzPolicy): Promise<void> {
    this.merge(clientUuid, permissionId, permission);
  }

  async listProviders(clientUuid: string): Promise<AuthzPolicyProvider[]> {
    serverOf(this.store, clientUuid);
    return structuredClone([...PROVIDERS]);
  }

  private merge(clientUuid: string, permissionId: string, permission: AuthzPolicy): void {
    const server = serverOf(this.store, clientUuid);
    const current = requirePolicy(server, permissionId);
    server.policies.set(permissionId, { ...current, ...structuredClone(permission), id: permissionId });
  }
}
