import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { asArray, asRecord } from '../../internal/payload.js';
import { RealmsPort } from './realms.port.js';
import type { KeycloakRealm, RealmKey } from './realms.types.js';

export class RealmsAdapter extends RealmsPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  async get(): Promise<KeycloakRealm> {
    const response = await this.connection.admin('GET', '');
    return response.data as KeycloakRealm;
  }

  async update(input: Partial<KeycloakRealm>): Promise<void> {
    await this.connection.admin('PUT', '', { json: input });
  }

  async listKeys(): Promise<RealmKey[]> {
    const response = await this.connection.admin('GET', '/keys');
    return asArray<RealmKey>(asRecord(response.data)['keys']);
  }
}
