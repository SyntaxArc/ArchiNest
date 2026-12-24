import { randomUUID } from 'node:crypto';
import { KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import { matches, page } from '../../mocks/mock-store.js';
import type { MockStore } from '../../mocks/mock-store.js';
import type { KeycloakSession } from '../sessions/sessions.types.js';
import type { ManagementPermission } from '../shared/management-permission.types.js';
import type { KeycloakUser } from '../users/users.types.js';
import { withClientDefaults } from './client-defaults.js';
import { ClientsPort } from './clients.port.js';
import type {
  ClientSearchQuery,
  ClientSecretRepresentation,
  ClientSessionsQuery,
  CreateClientInput,
  KeycloakClient,
} from './clients.types.js';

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
    return this.view(this.store.requireClient(id).representation);
  }

  async getByClientId(clientId: string): Promise<KeycloakClient> {
    return this.view(this.store.clientByClientId(clientId).representation);
  }

  private view(representation: KeycloakClient): KeycloakClient {
    const nodes = [...(this.store.client.nodes.get(representation.id) ?? [])];
    return { ...representation, registeredNodes: Object.fromEntries(nodes.map((node) => [node, 0])) };
  }

  async create(input: CreateClientInput, skipExists = true): Promise<string> {
    const existing = [...this.store.clients].find(([, client]) => client.representation.clientId === input.clientId);
    if (existing !== undefined) {
      if (skipExists) return existing[0];
      throw new KeycloakResourceExistsError({ clientId: input.clientId });
    }
    const { secret, ...representation } = withClientDefaults(input);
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
    this.store.client.rotatedSecrets.set(id, client.secret);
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

  async getRotatedSecret(id: string): Promise<ClientSecretRepresentation> {
    this.store.requireClient(id);
    const value = this.store.client.rotatedSecrets.get(id);
    if (value === undefined) throw new KeycloakResourceNotFoundError({ id, reason: 'no rotated secret' });
    return { type: 'secret', value };
  }

  async invalidateRotatedSecret(id: string): Promise<void> {
    await this.getRotatedSecret(id);
    this.store.client.rotatedSecrets.delete(id);
  }

  async regenerateRegistrationAccessToken(id: string): Promise<string> {
    this.store.requireClient(id);
    return randomUUID();
  }

  async getManagementPermissions(id: string): Promise<ManagementPermission> {
    this.store.requireClient(id);
    return this.store.role.permission(`client:${id}`);
  }

  async updateManagementPermissions(id: string, input: ManagementPermission): Promise<ManagementPermission> {
    this.store.requireClient(id);
    return this.store.role.setPermission(`client:${id}`, input);
  }

  async registerNode(id: string, node: string): Promise<void> {
    this.store.requireClient(id);
    this.store.client.nodes.set(id, new Set([...(this.store.client.nodes.get(id) ?? []), node]));
  }

  async unregisterNode(id: string, node: string): Promise<void> {
    this.store.requireClient(id);
    if (this.store.client.nodes.get(id)?.delete(node) !== true) throw new KeycloakResourceNotFoundError({ node });
  }

  async testNodesAvailable(id: string): Promise<Record<string, unknown>> {
    this.store.requireClient(id);
    return { successRequests: [...(this.store.client.nodes.get(id) ?? [])] };
  }

  async countSessions(id: string): Promise<number> {
    return (await this.listUserSessions(id)).length;
  }

  async countOfflineSessions(id: string): Promise<number> {
    this.store.requireClient(id);
    return 0;
  }

  async listUserSessions(id: string, query?: ClientSessionsQuery): Promise<KeycloakSession[]> {
    const { clientId } = this.store.requireClient(id).representation;
    const sessions = [...this.store.sessions.values()]
      .filter((session) => session.clientId === clientId)
      .map((session) => this.store.toSession(session));
    return page(sessions, query?.first, query?.max);
  }

  async listOfflineSessions(id: string): Promise<KeycloakSession[]> {
    this.store.requireClient(id);
    return [];
  }

  async pushRevocation(id: string): Promise<Record<string, unknown>> {
    this.store.requireClient(id);
    return {};
  }
}
