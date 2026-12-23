import type { FederatedIdentity, UserProfileConfig } from '../../resources/users/users.types.js';

function defaultProfile(): UserProfileConfig {
  return { attributes: ['username', 'email', 'firstName', 'lastName'].map((name) => ({ name })) };
}

export class UserState {
  readonly federated = new Map<string, Map<string, FederatedIdentity>>();
  profile: UserProfileConfig = defaultProfile();

  clear(): void {
    this.federated.clear();
    this.profile = defaultProfile();
  }

  identitiesOf(userId: string): Map<string, FederatedIdentity> {
    const identities = this.federated.get(userId) ?? new Map<string, FederatedIdentity>();
    this.federated.set(userId, identities);
    return identities;
  }
}
