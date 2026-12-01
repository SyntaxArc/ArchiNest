import type { KeycloakRealm, RealmKey } from './realms.types.js';

export abstract class RealmsPort {
  abstract get(): Promise<KeycloakRealm>;
  abstract update(input: Partial<KeycloakRealm>): Promise<void>;
  abstract listKeys(): Promise<RealmKey[]>;
}
