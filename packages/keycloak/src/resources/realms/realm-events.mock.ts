import { KeycloakResourceNotFoundError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import type { MockRealm } from '../../mocks/stores/realm-state.js';
import { RealmEventsPort } from './realm-events.port.js';
import type { RealmAdminEvent, RealmAdminEventQuery, RealmEvent, RealmEventQuery, RealmEventsConfig } from './realms.types.js';

export class RealmEventsMock extends RealmEventsPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async list(query?: RealmEventQuery, realm?: string): Promise<RealmEvent[]> {
    const events = this.require(realm).events.filter((event) => query?.type === undefined || event.type === query.type);
    return events.slice(query?.first ?? 0, (query?.first ?? 0) + (query?.max ?? 100));
  }

  async clear(realm?: string): Promise<void> {
    this.require(realm).events.length = 0;
  }

  async listAdmin(query?: RealmAdminEventQuery, realm?: string): Promise<RealmAdminEvent[]> {
    const events = this.require(realm).adminEvents.filter(
      (event) => query?.operationTypes === undefined || event.operationType === query.operationTypes,
    );
    return events.slice(query?.first ?? 0, (query?.first ?? 0) + (query?.max ?? 100));
  }

  async clearAdmin(realm?: string): Promise<void> {
    this.require(realm).adminEvents.length = 0;
  }

  async getConfig(realm?: string): Promise<RealmEventsConfig> {
    return { ...this.require(realm).eventsConfig };
  }

  async updateConfig(config: RealmEventsConfig, realm?: string): Promise<void> {
    const target = this.require(realm);
    target.eventsConfig = { ...target.eventsConfig, ...config };
  }

  private require(name: string = this.store.realm): MockRealm {
    const realm = this.store.realmState.find(name);
    if (realm === undefined) throw new KeycloakResourceNotFoundError({ realm: name });
    return realm;
  }
}
