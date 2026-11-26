import { resolveClientUuid } from '../../internal/client-directory.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { asArray, segment } from '../../internal/payload.js';
import { RolesPort } from './roles.port.js';
import type { KeycloakRole } from './roles.types.js';

export class RolesAdapter extends RolesPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  async listRealm(search?: string): Promise<KeycloakRole[]> {
    const response = await this.connection.admin('GET', '/roles', { query: { search } });
    return asArray<KeycloakRole>(response.data);
  }

  async getRealm(name: string): Promise<KeycloakRole> {
    const response = await this.connection.admin('GET', `/roles/${segment(name)}`);
    return response.data as KeycloakRole;
  }

  async createRealm(role: KeycloakRole): Promise<void> {
    await this.connection.admin('POST', '/roles', { json: role, creating: true });
  }

  async deleteRealm(name: string): Promise<void> {
    await this.connection.admin('DELETE', `/roles/${segment(name)}`);
  }

  async listClient(clientId: string): Promise<KeycloakRole[]> {
    const uuid = await resolveClientUuid(this.connection, clientId);
    const response = await this.connection.admin('GET', `/clients/${segment(uuid)}/roles`);
    return asArray<KeycloakRole>(response.data);
  }

  async createClient(clientId: string, role: KeycloakRole): Promise<void> {
    const uuid = await resolveClientUuid(this.connection, clientId);
    await this.connection.admin('POST', `/clients/${segment(uuid)}/roles`, { json: role, creating: true });
  }

  async deleteClient(clientId: string, name: string): Promise<void> {
    const uuid = await resolveClientUuid(this.connection, clientId);
    await this.connection.admin('DELETE', `/clients/${segment(uuid)}/roles/${segment(name)}`);
  }
}
