import type { KeycloakUser } from '../users/users.types.js';
import type { ClientSearchQuery, CreateClientInput, KeycloakClient } from './clients.types.js';

export abstract class ClientsPort {
  abstract list(query?: ClientSearchQuery): Promise<KeycloakClient[]>;
  abstract get(id: string): Promise<KeycloakClient>;
  abstract getByClientId(clientId: string): Promise<KeycloakClient>;
  abstract create(input: CreateClientInput): Promise<string>;
  abstract update(id: string, input: Partial<CreateClientInput>): Promise<void>;
  abstract delete(id: string): Promise<void>;
  abstract getSecret(id: string): Promise<string>;
  abstract regenerateSecret(id: string): Promise<string>;
  abstract getServiceAccountUser(id: string): Promise<KeycloakUser>;
}
