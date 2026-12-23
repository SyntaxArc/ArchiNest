import type { AdminRequest, KeycloakConnection } from '../../internal/keycloak.connection.js';
import { asRecord } from '../../internal/payload.js';
import { ClientPoliciesPort } from './client-policies.port.js';
import type { ClientPolicies, ClientProfiles, ClientTypes } from './realms.types.js';

export class ClientPoliciesAdapter extends ClientPoliciesPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  getPolicies(includeGlobal?: boolean, realm?: string): Promise<ClientPolicies> {
    return this.read('/client-policies/policies', { 'include-global-policies': includeGlobal }, realm);
  }

  updatePolicies(policies: ClientPolicies, realm?: string): Promise<void> {
    return this.write('/client-policies/policies', policies, realm);
  }

  getProfiles(includeGlobal?: boolean, realm?: string): Promise<ClientProfiles> {
    return this.read('/client-policies/profiles', { 'include-global-profiles': includeGlobal }, realm);
  }

  updateProfiles(profiles: ClientProfiles, realm?: string): Promise<void> {
    return this.write('/client-policies/profiles', profiles, realm);
  }

  getClientTypes(realm?: string): Promise<ClientTypes> {
    return this.read('/client-types', {}, realm);
  }

  updateClientTypes(clientTypes: ClientTypes, realm?: string): Promise<void> {
    return this.write('/client-types', clientTypes, realm);
  }

  private async read(
    path: string,
    query: Record<string, boolean | undefined>,
    realm: string | undefined,
  ): Promise<Record<string, unknown>> {
    return asRecord((await this.connection.admin('GET', path, { query, ...this.scope(realm) })).data);
  }

  private async write(path: string, json: unknown, realm: string | undefined): Promise<void> {
    await this.connection.admin('PUT', path, { json, ...this.scope(realm) });
  }

  private scope(realm: string | undefined): AdminRequest {
    return realm === undefined ? {} : { realm };
  }
}
