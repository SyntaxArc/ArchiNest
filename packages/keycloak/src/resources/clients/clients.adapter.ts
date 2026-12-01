import { resolveClientUuid } from '../../internal/client-directory.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { asArray, createdId, secretValue, segment } from '../../internal/payload.js';
import type { KeycloakUser } from '../users/users.types.js';
import { ClientsPort } from './clients.port.js';
import type { ClientSearchQuery, CreateClientInput, KeycloakClient } from './clients.types.js';

export class ClientsAdapter extends ClientsPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  async list(query?: ClientSearchQuery): Promise<KeycloakClient[]> {
    const response = await this.connection.admin('GET', '/clients', {
      query: { clientId: query?.clientId, search: query?.search, first: query?.first, max: query?.max },
    });
    return asArray<KeycloakClient>(response.data);
  }

  async get(id: string): Promise<KeycloakClient> {
    const response = await this.connection.admin('GET', `/clients/${segment(id)}`);
    return response.data as KeycloakClient;
  }

  async getByClientId(clientId: string): Promise<KeycloakClient> {
    const uuid = await resolveClientUuid(this.connection, clientId);
    return this.get(uuid);
  }

  async create(input: CreateClientInput): Promise<string> {
    const response = await this.connection.admin('POST', '/clients', { json: input, creating: true });
    return createdId(response);
  }

  async update(id: string, input: Partial<CreateClientInput>): Promise<void> {
    const current = await this.get(id);
    await this.connection.admin('PUT', `/clients/${segment(id)}`, { json: { ...current, ...input } });
    this.connection.clientUuids.delete(current.clientId);
  }

  async delete(id: string): Promise<void> {
    const current = await this.get(id);
    await this.connection.admin('DELETE', `/clients/${segment(id)}`);
    this.connection.clientUuids.delete(current.clientId);
  }

  async getSecret(id: string): Promise<string> {
    const response = await this.connection.admin('GET', `/clients/${segment(id)}/client-secret`);
    return secretValue(response.data);
  }

  async regenerateSecret(id: string): Promise<string> {
    const response = await this.connection.admin('POST', `/clients/${segment(id)}/client-secret`);
    return secretValue(response.data);
  }

  async getServiceAccountUser(id: string): Promise<KeycloakUser> {
    const response = await this.connection.admin('GET', `/clients/${segment(id)}/service-account-user`);
    return response.data as KeycloakUser;
  }
}
