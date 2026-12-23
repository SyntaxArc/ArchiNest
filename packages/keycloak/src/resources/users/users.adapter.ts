import { KeycloakResourceNotFoundError } from '@archinest/core';
import { adminGet, adminList } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { asArray, asRecord, createdId, segment } from '../../internal/payload.js';
import type { KeycloakSession } from '../sessions/sessions.types.js';
import { UsersPort } from './users.port.js';
import type {
  CreateUserInput,
  FederatedIdentity,
  ImpersonationResult,
  KeycloakCredential,
  KeycloakUser,
  UpdateUserInput,
  UserConsent,
  UserGroupQuery,
  UserProfileConfig,
  UserSearchQuery,
} from './users.types.js';

function userQuery(query: UserSearchQuery | undefined): Record<string, string | number | boolean | undefined> {
  return {
    search: query?.search,
    username: query?.username,
    email: query?.email,
    firstName: query?.firstName,
    lastName: query?.lastName,
    enabled: query?.enabled,
    exact: query?.exact,
    first: query?.first,
    max: query?.max,
  };
}

export class UsersAdapter extends UsersPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  async create(input: CreateUserInput): Promise<string> {
    const { password, temporaryPassword, ...rest } = input;
    const representation: Record<string, unknown> = { enabled: true, ...rest };
    if (password !== undefined) {
      representation['credentials'] = [{ type: 'password', value: password, temporary: temporaryPassword ?? false }];
    }
    const response = await this.connection.admin('POST', '/users', { json: representation, creating: true });
    return createdId(response);
  }

  async get(userId: string): Promise<KeycloakUser> {
    const response = await this.connection.admin('GET', `/users/${segment(userId)}`);
    return response.data as KeycloakUser;
  }

  async getByUsername(username: string): Promise<KeycloakUser> {
    const users = await this.search({ username, exact: true, max: 1 });
    const user = users[0];
    if (user === undefined) throw new KeycloakResourceNotFoundError({ username });
    return user;
  }

  async getByEmail(email: string): Promise<KeycloakUser> {
    const users = await this.search({ email, exact: true, max: 1 });
    const user = users[0];
    if (user === undefined) throw new KeycloakResourceNotFoundError({ email });
    return user;
  }

  async search(query?: UserSearchQuery): Promise<KeycloakUser[]> {
    const response = await this.connection.admin('GET', '/users', {
      query: { ...userQuery(query), briefRepresentation: false },
    });
    return asArray<KeycloakUser>(response.data);
  }

  async count(query?: UserSearchQuery): Promise<number> {
    const response = await this.connection.admin('GET', '/users/count', { query: userQuery(query) });
    return typeof response.data === 'number' ? response.data : 0;
  }

  async update(userId: string, input: UpdateUserInput): Promise<void> {
    const current = await this.get(userId);
    await this.connection.admin('PUT', `/users/${segment(userId)}`, { json: { ...current, ...input } });
  }

  async delete(userId: string): Promise<void> {
    await this.connection.admin('DELETE', `/users/${segment(userId)}`);
  }

  setEnabled(userId: string, enabled: boolean): Promise<void> {
    return this.update(userId, { enabled });
  }

  async setPassword(userId: string, password: string, temporary = false): Promise<void> {
    await this.connection.admin('PUT', `/users/${segment(userId)}/reset-password`, {
      json: { type: 'password', value: password, temporary },
    });
  }

  async listCredentials(userId: string): Promise<KeycloakCredential[]> {
    const response = await this.connection.admin('GET', `/users/${segment(userId)}/credentials`);
    return asArray<KeycloakCredential>(response.data);
  }

  async deleteCredential(userId: string, credentialId: string): Promise<void> {
    await this.connection.admin('DELETE', `/users/${segment(userId)}/credentials/${segment(credentialId)}`);
  }

  async countGroups(userId: string, query?: UserGroupQuery): Promise<number> {
    const data = await adminGet(this.connection, `/users/${segment(userId)}/groups/count`, query);
    return Number(asRecord(data)['count'] ?? 0);
  }

  async moveCredentialToFirst(userId: string, credentialId: string): Promise<void> {
    await this.connection.admin('POST', `${this.credentialAt(userId, credentialId)}/moveToFirst`);
  }

  async moveCredentialAfter(userId: string, credentialId: string, previousCredentialId: string): Promise<void> {
    const path = `${this.credentialAt(userId, credentialId)}/moveAfter/${segment(previousCredentialId)}`;
    await this.connection.admin('POST', path);
  }

  async disableCredentialTypes(userId: string, credentialTypes: string[]): Promise<void> {
    await this.connection.admin('PUT', `/users/${segment(userId)}/disable-credential-types`, { json: credentialTypes });
  }

  listConfiguredCredentialTypes(userId: string): Promise<string[]> {
    return adminList(this.connection, `/users/${segment(userId)}/configured-user-storage-credential-types`);
  }

  listConsents(userId: string): Promise<UserConsent[]> {
    return adminList(this.connection, `/users/${segment(userId)}/consents`);
  }

  async revokeConsent(userId: string, clientId: string): Promise<void> {
    await this.connection.admin('DELETE', `/users/${segment(userId)}/consents/${segment(clientId)}`);
  }

  listFederatedIdentities(userId: string): Promise<FederatedIdentity[]> {
    return adminList(this.connection, `/users/${segment(userId)}/federated-identity`);
  }

  async addFederatedIdentity(userId: string, provider: string, identity: FederatedIdentity): Promise<void> {
    const path = `/users/${segment(userId)}/federated-identity/${segment(provider)}`;
    await this.connection.admin('POST', path, { json: identity, creating: true });
  }

  async removeFederatedIdentity(userId: string, provider: string): Promise<void> {
    await this.connection.admin('DELETE', `/users/${segment(userId)}/federated-identity/${segment(provider)}`);
  }

  listOfflineSessions(userId: string, clientUuid: string): Promise<KeycloakSession[]> {
    return adminList(this.connection, `/users/${segment(userId)}/offline-sessions/${segment(clientUuid)}`);
  }

  async getUnmanagedAttributes(userId: string): Promise<Record<string, string[]>> {
    const data = await adminGet(this.connection, `/users/${segment(userId)}/unmanagedAttributes`);
    return asRecord(data) as Record<string, string[]>;
  }

  async impersonate(userId: string): Promise<ImpersonationResult> {
    const response = await this.connection.admin('POST', `/users/${segment(userId)}/impersonation`);
    return asRecord(response.data) as ImpersonationResult;
  }

  getProfileConfig(): Promise<UserProfileConfig> {
    return adminGet(this.connection, '/users/profile');
  }

  async updateProfileConfig(config: UserProfileConfig): Promise<UserProfileConfig> {
    const response = await this.connection.admin('PUT', '/users/profile', { json: config });
    return response.data as UserProfileConfig;
  }

  async getProfileMetadata(): Promise<Record<string, unknown>> {
    return asRecord(await adminGet(this.connection, '/users/profile/metadata'));
  }

  private credentialAt(userId: string, credentialId: string): string {
    return `/users/${segment(userId)}/credentials/${segment(credentialId)}`;
  }
}
