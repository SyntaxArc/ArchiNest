import type { KeycloakSession } from '../sessions/sessions.types.js';
import type { ManagementPermission } from '../shared/management-permission.types.js';
import type { KeycloakUser } from '../users/users.types.js';
import type {
  ClientSearchQuery,
  ClientSecretRepresentation,
  ClientSessionsQuery,
  CreateClientInput,
  KeycloakClient,
} from './clients.types.js';

export abstract class ClientsPort {
  abstract list(query?: ClientSearchQuery): Promise<KeycloakClient[]>;
  abstract get(id: string): Promise<KeycloakClient>;
  abstract getByClientId(clientId: string): Promise<KeycloakClient>;
  abstract create(input: CreateClientInput, skipExists?: boolean, realm?: string): Promise<string>;
  abstract update(id: string, input: Partial<CreateClientInput>): Promise<void>;
  abstract delete(id: string): Promise<void>;
  abstract getSecret(id: string): Promise<string>;
  abstract regenerateSecret(id: string): Promise<string>;
  abstract getServiceAccountUser(id: string): Promise<KeycloakUser>;
  abstract getRotatedSecret(id: string): Promise<ClientSecretRepresentation>;
  abstract invalidateRotatedSecret(id: string): Promise<void>;
  abstract regenerateRegistrationAccessToken(id: string): Promise<string>;
  abstract getManagementPermissions(id: string): Promise<ManagementPermission>;
  abstract updateManagementPermissions(id: string, input: ManagementPermission): Promise<ManagementPermission>;
  abstract registerNode(id: string, node: string): Promise<void>;
  abstract unregisterNode(id: string, node: string): Promise<void>;
  abstract testNodesAvailable(id: string): Promise<Record<string, unknown>>;
  abstract countSessions(id: string): Promise<number>;
  abstract countOfflineSessions(id: string): Promise<number>;
  abstract listUserSessions(id: string, query?: ClientSessionsQuery): Promise<KeycloakSession[]>;
  abstract listOfflineSessions(id: string, query?: ClientSessionsQuery): Promise<KeycloakSession[]>;
  abstract pushRevocation(id: string): Promise<Record<string, unknown>>;
}
