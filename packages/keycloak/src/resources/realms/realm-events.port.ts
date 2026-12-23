import type { RealmAdminEvent, RealmAdminEventQuery, RealmEvent, RealmEventQuery, RealmEventsConfig } from './realms.types.js';

export abstract class RealmEventsPort {
  abstract list(query?: RealmEventQuery, realm?: string): Promise<RealmEvent[]>;
  abstract clear(realm?: string): Promise<void>;
  abstract listAdmin(query?: RealmAdminEventQuery, realm?: string): Promise<RealmAdminEvent[]>;
  abstract clearAdmin(realm?: string): Promise<void>;
  abstract getConfig(realm?: string): Promise<RealmEventsConfig>;
  abstract updateConfig(config: RealmEventsConfig, realm?: string): Promise<void>;
}
