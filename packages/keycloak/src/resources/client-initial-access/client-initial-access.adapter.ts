import { adminList } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { segment } from '../../internal/payload.js';
import { ClientInitialAccessPort } from './client-initial-access.port.js';
import type { ClientInitialAccess, ClientInitialAccessInput } from './client-initial-access.types.js';

const BASE = '/clients-initial-access';

export class ClientInitialAccessAdapter extends ClientInitialAccessPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  list(): Promise<ClientInitialAccess[]> {
    return adminList(this.connection, BASE);
  }

  async create(input: ClientInitialAccessInput): Promise<ClientInitialAccess> {
    const response = await this.connection.admin('POST', BASE, { json: input });
    return response.data as ClientInitialAccess;
  }

  async delete(accessId: string): Promise<void> {
    await this.connection.admin('DELETE', `${BASE}/${segment(accessId)}`);
  }
}
