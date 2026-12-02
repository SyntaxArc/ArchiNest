import { randomUUID } from 'node:crypto';
import { KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import { matches, page } from '../../mocks/mock-store.js';
import type { MockStore } from '../../mocks/mock-store.js';
import type { KeycloakUser } from '../users/users.types.js';
import { ClientsPort } from './clients.port.js';
import type { ClientSearchQuery, CreateClientInput, KeycloakClient } from './clients.types.js';

export class ClientsMock extends ClientsPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async list(query?: ClientSearchQuery): Promise<KeycloakClient[]> {
    const clients = [...this.store.clients.values()]
      .map((client) => client.representation)
      .filter((client) => matches(client.clientId, query?.clientId, query?.search !== true))
      .map((client) => ({ ...client }));
    return page(clients, query?.first, query?.max);
  }

  async get(id: string): Promise<KeycloakClient> {
    return { ...this.store.requireClient(id).representation };
  }

  async getByClientId(clientId: string): Promise<KeycloakClient> {
    return { ...this.store.clientByClientId(clientId).representation };
  }

  async create(input: CreateClientInput): Promise<string> {
    if ([...this.store.clients.values()].some((client) => client.representation.clientId === input.clientId)) {
      throw new KeycloakResourceExistsError({ clientId: input.clientId });
    }
    const { secret, ...representation } = input;
    return this.store.registerClient(representation, typeof secret === 'string' ? secret : undefined);
  }

  async update(id: string, input: Partial<CreateClientInput>): Promise<void> {
    const client = this.store.requireClient(id);
    client.representation = { ...client.representation, ...input, id };
  }

  async delete(id: string): Promise<void> {
    this.store.requireClient(id);
    this.store.clients.delete(id);
  }

  async getSecret(id: string): Promise<string> {
    return this.store.requireClient(id).secret;
  }

  async regenerateSecret(id: string): Promise<string> {
    const client = this.store.requireClient(id);
    client.secret = randomUUID();
    return client.secret;
  }

  async getServiceAccountUser(id: string): Promise<KeycloakUser> {
    const client = this.store.requireClient(id);
    if (client.representation.serviceAccountsEnabled !== true) {
      throw new KeycloakResourceNotFoundError({ id, reason: 'service accounts are not enabled' });
    }
    const name = `service-account-${client.representation.clientId}`;
    return { id: name, username: name, enabled: true };
  }
}
