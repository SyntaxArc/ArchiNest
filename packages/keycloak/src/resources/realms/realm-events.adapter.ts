import type { AdminRequest, KeycloakConnection } from '../../internal/keycloak.connection.js';
import { asArray, asRecord } from '../../internal/payload.js';
import type { Query } from '../../internal/admin-requests.js';
import { RealmEventsPort } from './realm-events.port.js';
import type { RealmAdminEvent, RealmAdminEventQuery, RealmEvent, RealmEventQuery, RealmEventsConfig } from './realms.types.js';

export class RealmEventsAdapter extends RealmEventsPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  async list(query?: RealmEventQuery, realm?: string): Promise<RealmEvent[]> {
    const extra = { ...this.scope(realm), query: { ...query } as Query };
    return asArray<RealmEvent>((await this.connection.admin('GET', '/events', extra)).data);
  }

  async clear(realm?: string): Promise<void> {
    await this.connection.admin('DELETE', '/events', this.scope(realm));
  }

  async listAdmin(query?: RealmAdminEventQuery, realm?: string): Promise<RealmAdminEvent[]> {
    const extra = { ...this.scope(realm), query: { ...query } as Query };
    return asArray<RealmAdminEvent>((await this.connection.admin('GET', '/admin-events', extra)).data);
  }

  async clearAdmin(realm?: string): Promise<void> {
    await this.connection.admin('DELETE', '/admin-events', this.scope(realm));
  }

  async getConfig(realm?: string): Promise<RealmEventsConfig> {
    return asRecord((await this.connection.admin('GET', '/events/config', this.scope(realm))).data);
  }

  async updateConfig(config: RealmEventsConfig, realm?: string): Promise<void> {
    await this.connection.admin('PUT', '/events/config', { json: config, ...this.scope(realm) });
  }

  private scope(realm: string | undefined): AdminRequest {
    return realm === undefined ? {} : { realm };
  }
}
