import type { CreateUserInput, KeycloakCredential, KeycloakUser, UpdateUserInput, UserSearchQuery } from './users.types.js';

export abstract class UsersPort {
  abstract create(input: CreateUserInput): Promise<string>;
  abstract get(userId: string): Promise<KeycloakUser>;
  abstract getByUsername(username: string): Promise<KeycloakUser>;
  abstract getByEmail(email: string): Promise<KeycloakUser>;
  abstract search(query?: UserSearchQuery): Promise<KeycloakUser[]>;
  abstract count(query?: UserSearchQuery): Promise<number>;
  abstract update(userId: string, input: UpdateUserInput): Promise<void>;
  abstract delete(userId: string): Promise<void>;
  abstract setEnabled(userId: string, enabled: boolean): Promise<void>;
  abstract setPassword(userId: string, password: string, temporary?: boolean): Promise<void>;
  abstract listCredentials(userId: string): Promise<KeycloakCredential[]>;
  abstract deleteCredential(userId: string, credentialId: string): Promise<void>;

  enable(userId: string): Promise<void> {
    return this.setEnabled(userId, true);
  }

  disable(userId: string): Promise<void> {
    return this.setEnabled(userId, false);
  }

  resetPassword(userId: string, password: string): Promise<void> {
    return this.setPassword(userId, password, true);
  }
}
