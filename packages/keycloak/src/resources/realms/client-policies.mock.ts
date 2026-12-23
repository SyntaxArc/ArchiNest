import { KeycloakResourceNotFoundError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import type { MockRealm } from '../../mocks/stores/realm-state.js';
import { ClientPoliciesPort } from './client-policies.port.js';
import type { ClientPolicies, ClientProfiles, ClientTypes } from './realms.types.js';

export class ClientPoliciesMock extends ClientPoliciesPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async getPolicies(_includeGlobal?: boolean, realm?: string): Promise<ClientPolicies> {
    return structuredClone(this.require(realm).policies);
  }

  async updatePolicies(policies: ClientPolicies, realm?: string): Promise<void> {
    this.require(realm).policies = structuredClone(policies);
  }

  async getProfiles(_includeGlobal?: boolean, realm?: string): Promise<ClientProfiles> {
    return structuredClone(this.require(realm).profiles);
  }

  async updateProfiles(profiles: ClientProfiles, realm?: string): Promise<void> {
    this.require(realm).profiles = structuredClone(profiles);
  }

  async getClientTypes(realm?: string): Promise<ClientTypes> {
    return structuredClone(this.require(realm).clientTypes);
  }

  async updateClientTypes(clientTypes: ClientTypes, realm?: string): Promise<void> {
    this.require(realm).clientTypes = structuredClone(clientTypes);
  }

  private require(name: string = this.store.realm): MockRealm {
    const realm = this.store.realmState.find(name);
    if (realm === undefined) throw new KeycloakResourceNotFoundError({ realm: name });
    return realm;
  }
}
