import { KeycloakResourceNotFoundError } from '@archinest/core';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { asArray, createdId, segment } from '../../internal/payload.js';
import { UsersPort } from './users.port.js';
import type { CreateUserInput, KeycloakCredential, KeycloakUser, UpdateUserInput, UserSearchQuery } from './users.types.js';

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
}
