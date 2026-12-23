import type { ManagementPermission } from '../../resources/shared/management-permission.types.js';
import type {
  ClientPolicies,
  ClientProfiles,
  ClientTypes,
  KeycloakRealm,
  RealmAdminEvent,
  RealmEvent,
  RealmEventsConfig,
} from '../../resources/realms/realms.types.js';

export interface MockRealm {
  representation: KeycloakRealm;
  events: RealmEvent[];
  adminEvents: RealmAdminEvent[];
  eventsConfig: RealmEventsConfig;
  policies: ClientPolicies;
  profiles: ClientProfiles;
  clientTypes: ClientTypes;
  defaultGroups: Set<string>;
  localization: Map<string, Record<string, string>>;
  usersPermission: ManagementPermission;
}

export function mockRealm(representation: KeycloakRealm): MockRealm {
  return {
    representation,
    events: [],
    adminEvents: [],
    eventsConfig: { eventsEnabled: false, adminEventsEnabled: false },
    policies: { policies: [] },
    profiles: { profiles: [] },
    clientTypes: { realmClientTypes: [], globalClientTypes: [] },
    defaultGroups: new Set(),
    localization: new Map(),
    usersPermission: { enabled: false },
  };
}

export class RealmState {
  private readonly realms = new Map<string, MockRealm>();

  constructor(private readonly configured: string) {
    this.clear();
  }

  clear(): void {
    this.realms.clear();
    this.realms.set(this.configured, mockRealm({ realm: this.configured, enabled: true }));
  }

  find(name: string): MockRealm | undefined {
    return this.realms.get(name);
  }

  add(realm: MockRealm): void {
    this.realms.set(realm.representation.realm, realm);
  }

  remove(name: string): void {
    this.realms.delete(name);
  }

  all(): MockRealm[] {
    return [...this.realms.values()];
  }

  recordAdminEvent(operationType: string, resourceType: string, resourcePath: string): void {
    const realm = this.realms.get(this.configured);
    if (realm?.eventsConfig.adminEventsEnabled !== true) return;
    realm.adminEvents.push({ time: Date.now(), operationType, resourceType, resourcePath });
  }
}
