import { KeycloakResourceExistsError } from '@archinest/core';
import { resolveClientUuid } from '../../internal/client-directory.js';
import { adminGet, adminList } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { asArray, asRecord, createdId, secretValue, segment } from '../../internal/payload.js';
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

  async create(input: CreateClientInput, skipExists = true, realm?: string): Promise<string> {
    const scope = realm === undefined ? {} : { realm };
    const json = withClientDefaults(input);
    try {
      return createdId(await this.connection.admin('POST', '/clients', { json, creating: true, ...scope }));
    } catch (error) {
      if (!skipExists || !(error instanceof KeycloakResourceExistsError)) throw error;
      return resolveClientUuid(this.connection, input.clientId, realm);
    }
  }

  async update(id: string, input: Partial<CreateClientInput>): Promise<void> {
    const current = await this.get(id);
    await this.connection.admin('PUT', `/clients/${segment(id)}`, { json: { ...current, ...input } });
    this.connection.clientUuids.delete(JSON.stringify([this.connection.config.REALM_NAME, current.clientId]));
  }

  async delete(id: string): Promise<void> {
    const current = await this.get(id);
    await this.connection.admin('DELETE', `/clients/${segment(id)}`);
    this.connection.clientUuids.delete(JSON.stringify([this.connection.config.REALM_NAME, current.clientId]));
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

  getRotatedSecret(id: string): Promise<ClientSecretRepresentation> {
    return adminGet(this.connection, `/clients/${segment(id)}/client-secret/rotated`);
  }

  async invalidateRotatedSecret(id: string): Promise<void> {
    await this.connection.admin('DELETE', `/clients/${segment(id)}/client-secret/rotated`);
  }

  async regenerateRegistrationAccessToken(id: string): Promise<string> {
    const response = await this.connection.admin('POST', `/clients/${segment(id)}/registration-access-token`);
    const token = asRecord(response.data)['registrationAccessToken'];
    return typeof token === 'string' ? token : '';
  }

  getManagementPermissions(id: string): Promise<ManagementPermission> {
    return adminGet(this.connection, `/clients/${segment(id)}/management/permissions`);
  }

  async updateManagementPermissions(id: string, input: ManagementPermission): Promise<ManagementPermission> {
    const response = await this.connection.admin('PUT', `/clients/${segment(id)}/management/permissions`, { json: input });
    return response.data as ManagementPermission;
  }

  async registerNode(id: string, node: string): Promise<void> {
    await this.connection.admin('POST', `/clients/${segment(id)}/nodes`, { json: { node } });
  }

  async unregisterNode(id: string, node: string): Promise<void> {
    await this.connection.admin('DELETE', `/clients/${segment(id)}/nodes/${segment(node)}`);
  }

  async testNodesAvailable(id: string): Promise<Record<string, unknown>> {
    return asRecord(await adminGet(this.connection, `/clients/${segment(id)}/test-nodes-available`));
  }

  countSessions(id: string): Promise<number> {
    return this.countAt(`/clients/${segment(id)}/session-count`);
  }

  countOfflineSessions(id: string): Promise<number> {
    return this.countAt(`/clients/${segment(id)}/offline-session-count`);
  }

  listUserSessions(id: string, query?: ClientSessionsQuery): Promise<KeycloakSession[]> {
    return adminList(this.connection, `/clients/${segment(id)}/user-sessions`, query);
  }

  listOfflineSessions(id: string, query?: ClientSessionsQuery): Promise<KeycloakSession[]> {
    return adminList(this.connection, `/clients/${segment(id)}/offline-sessions`, query);
  }

  async pushRevocation(id: string): Promise<Record<string, unknown>> {
    const response = await this.connection.admin('POST', `/clients/${segment(id)}/push-revocation`);
    return asRecord(response.data);
  }

  private async countAt(path: string): Promise<number> {
    return Number(asRecord(await adminGet(this.connection, path))['count'] ?? 0);
  }
}
