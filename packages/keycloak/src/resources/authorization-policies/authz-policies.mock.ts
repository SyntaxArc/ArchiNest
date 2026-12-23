import type { MockStore } from '../../mocks/mock-store.js';
import type {
  AuthzPolicy,
  AuthzPolicyProvider,
  AuthzQuery,
  AuthzResource,
  AuthzScope,
} from '../authorization/authorization.types.js';
import { AuthzPoliciesPort } from './authz-policies.port.js';
import { PROVIDERS, insertPolicy, named, namedLike, requirePolicy, serverOf } from './authz-policy.store.js';

export class AuthzPoliciesMock extends AuthzPoliciesPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async create(clientUuid: string, policy: AuthzPolicy, skipExists?: boolean): Promise<AuthzPolicy> {
    return insertPolicy(serverOf(this.store, clientUuid), policy, skipExists);
  }

  createRolePolicy(clientUuid: string, policy: AuthzPolicy, skipExists?: boolean): Promise<AuthzPolicy> {
    return this.create(clientUuid, { type: 'role', ...policy }, skipExists);
  }

  createClientPolicy(clientUuid: string, policy: AuthzPolicy): Promise<AuthzPolicy> {
    return this.create(clientUuid, { type: 'client', ...policy });
  }

  async list(clientUuid: string): Promise<AuthzPolicy[]> {
    return structuredClone([...serverOf(this.store, clientUuid).policies.values()]);
  }

  async listFiltered(clientUuid: string, query: AuthzQuery): Promise<AuthzPolicy[]> {
    return namedLike(await this.list(clientUuid), query['name']);
  }

  async search(clientUuid: string, name: string): Promise<AuthzPolicy> {
    return named(await this.list(clientUuid), name);
  }

  async get(clientUuid: string, policyId: string): Promise<AuthzPolicy> {
    return structuredClone(requirePolicy(serverOf(this.store, clientUuid), policyId));
  }

  async delete(clientUuid: string, policyId: string): Promise<void> {
    const server = serverOf(this.store, clientUuid);
    requirePolicy(server, policyId);
    server.policies.delete(policyId);
    for (const policy of server.policies.values()) {
      if (policy.policies !== undefined) policy.policies = policy.policies.filter((id) => id !== policyId);
    }
  }

  async listClientPolicies(clientUuid: string): Promise<AuthzPolicy[]> {
    return (await this.list(clientUuid)).filter((policy) => policy.type === 'client');
  }

  async listProviders(clientUuid: string): Promise<AuthzPolicyProvider[]> {
    serverOf(this.store, clientUuid);
    return structuredClone([...PROVIDERS]);
  }

  async listAssociatedPolicies(clientUuid: string, policyId: string): Promise<AuthzPolicy[]> {
    const server = serverOf(this.store, clientUuid);
    const ids = requirePolicy(server, policyId).policies ?? [];
    return structuredClone(ids.map((id) => requirePolicy(server, id)));
  }

  async listResources(clientUuid: string, policyId: string): Promise<AuthzResource[]> {
    const server = serverOf(this.store, clientUuid);
    const ids = requirePolicy(server, policyId).resources ?? [];
    return structuredClone(ids.flatMap((id) => server.resources.get(id) ?? []));
  }

  async listScopes(clientUuid: string, policyId: string): Promise<AuthzScope[]> {
    const server = serverOf(this.store, clientUuid);
    const ids = requirePolicy(server, policyId).scopes ?? [];
    return structuredClone(ids.flatMap((id) => server.scopes.get(id) ?? []));
  }
}
