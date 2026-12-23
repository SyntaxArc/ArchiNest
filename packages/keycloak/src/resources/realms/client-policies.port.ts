import type { ClientPolicies, ClientProfiles, ClientTypes } from './realms.types.js';

export abstract class ClientPoliciesPort {
  abstract getPolicies(includeGlobal?: boolean, realm?: string): Promise<ClientPolicies>;
  abstract updatePolicies(policies: ClientPolicies, realm?: string): Promise<void>;
  abstract getProfiles(includeGlobal?: boolean, realm?: string): Promise<ClientProfiles>;
  abstract updateProfiles(profiles: ClientProfiles, realm?: string): Promise<void>;
  abstract getClientTypes(realm?: string): Promise<ClientTypes>;
  abstract updateClientTypes(clientTypes: ClientTypes, realm?: string): Promise<void>;
}
