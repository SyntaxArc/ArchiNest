import { resolveClientUuid } from '../../internal/client-directory.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { asArray, segment } from '../../internal/payload.js';
import { SessionsPort } from './sessions.port.js';
import type { KeycloakSession } from './sessions.types.js';

export class SessionsAdapter extends SessionsPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  async listForUser(userId: string): Promise<KeycloakSession[]> {
    const response = await this.connection.admin('GET', `/users/${segment(userId)}/sessions`);
    return asArray<KeycloakSession>(response.data);
  }

  async logoutUser(userId: string): Promise<void> {
    await this.connection.admin('POST', `/users/${segment(userId)}/logout`);
  }

  async delete(sessionId: string): Promise<void> {
    await this.connection.admin('DELETE', `/sessions/${segment(sessionId)}`);
  }

  async listForClient(clientId: string, first?: number, max?: number): Promise<KeycloakSession[]> {
    const uuid = await resolveClientUuid(this.connection, clientId);
    const response = await this.connection.admin('GET', `/clients/${segment(uuid)}/user-sessions`, {
      query: { first, max },
    });
    return asArray<KeycloakSession>(response.data);
  }
}
