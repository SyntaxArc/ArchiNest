import type { MockStore } from '../../mocks/mock-store.js';
import { RealmsPort } from './realms.port.js';
import type { KeycloakRealm, RealmKey } from './realms.types.js';

export class RealmsMock extends RealmsPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async get(): Promise<KeycloakRealm> {
    return { ...this.store.realmRepresentation };
  }

  async update(input: Partial<KeycloakRealm>): Promise<void> {
    this.store.realmRepresentation = { ...this.store.realmRepresentation, ...input, realm: this.store.realm };
  }

  async listKeys(): Promise<RealmKey[]> {
    return [{ kid: 'mock-key', algorithm: 'ES256', type: 'EC', status: 'ACTIVE', use: 'SIG' }];
  }
}
