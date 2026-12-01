import type { KeycloakSession } from './sessions.types.js';

export abstract class SessionsPort {
  abstract listForUser(userId: string): Promise<KeycloakSession[]>;
  abstract logoutUser(userId: string): Promise<void>;
  abstract delete(sessionId: string): Promise<void>;
  abstract listForClient(clientId: string, first?: number, max?: number): Promise<KeycloakSession[]>;
}
