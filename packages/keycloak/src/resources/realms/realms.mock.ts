import { KeycloakBadRequestError, KeycloakResourceNotFoundError, RealmAlreadyExistsError, UserAlreadyExistsError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import { mockRealm } from '../../mocks/stores/realm-state.js';
import type { MockRealm } from '../../mocks/stores/realm-state.js';
import type { KeycloakGroup } from '../groups/groups.types.js';
import type { ManagementPermission } from '../shared/management-permission.types.js';
import { RealmsPort } from './realms.port.js';
import type { KeycloakRealm, PartialExportOptions, PartialImportInput, PartialImportResult, RealmCreation, RealmKey, RealmKeys } from './realms.types.js';

export class RealmsMock extends RealmsPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async list(_briefRepresentation?: boolean): Promise<KeycloakRealm[]> {
    return this.store.realmState.all().map((realm) => ({ ...realm.representation }));
  }

  async create(input: KeycloakRealm, skipExists = true): Promise<RealmCreation> {
    if (this.store.realmState.find(input.realm) !== undefined) {
      if (skipExists) return { realm: input.realm, status: 'already_exists' };
      throw new RealmAlreadyExistsError({ realm: input.realm });
    }
    this.store.realmState.add(mockRealm({ enabled: true, displayName: input.realm, ...input }));
    return { realm: input.realm, status: 'created' };
  }

  async get(realm?: string): Promise<KeycloakRealm> {
    return { ...this.require(realm).representation };
  }

  async update(input: Partial<KeycloakRealm>, realm?: string): Promise<void> {
    const target = this.require(realm);
    target.representation = { ...target.representation, ...input, realm: target.representation.realm };
  }

  async delete(realm: string): Promise<void> {
    this.require(realm);
    this.store.realmState.remove(realm);
  }

  async getKeys(realm?: string): Promise<RealmKeys> {
    const keys = await this.listKeys(realm);
    return { active: Object.fromEntries(keys.map((key) => [key.algorithm ?? '', key.kid ?? ''])), keys };
  }

  async listKeys(realm?: string): Promise<RealmKey[]> {
    this.require(realm);
    return [{ kid: 'mock-key', algorithm: 'ES256', type: 'EC', status: 'ACTIVE', use: 'SIG' }];
  }

  async getClientSessionStats(realm?: string): Promise<Record<string, unknown>[]> {
    this.require(realm);
    return [];
  }

  async listCredentialRegistrators(realm?: string): Promise<string[]> {
    this.require(realm);
    return [];
  }

  async listDefaultGroups(realm?: string): Promise<KeycloakGroup[]> {
    return [...this.require(realm).defaultGroups].map((id) => this.store.toGroup(this.store.requireGroup(id)));
  }

  async addDefaultGroup(groupId: string, realm?: string): Promise<void> {
    this.store.requireGroup(groupId);
    this.require(realm).defaultGroups.add(groupId);
  }

  async removeDefaultGroup(groupId: string, realm?: string): Promise<void> {
    this.require(realm).defaultGroups.delete(groupId);
  }

  async listLocales(realm?: string): Promise<string[]> {
    return [...this.require(realm).localization.keys()];
  }

  async getLocalizationTexts(locale: string, realm?: string): Promise<Record<string, string>> {
    return { ...this.require(realm).localization.get(locale) };
  }

  async updateLocalizationTexts(locale: string, texts: Record<string, string>, realm?: string): Promise<void> {
    const localization = this.require(realm).localization;
    localization.set(locale, { ...localization.get(locale), ...texts });
  }

  async deleteLocalization(locale: string, realm?: string): Promise<void> {
    if (!this.require(realm).localization.delete(locale)) throw new KeycloakResourceNotFoundError({ locale });
  }

  async deleteLocalizationText(locale: string, key: string, realm?: string): Promise<void> {
    const texts = this.require(realm).localization.get(locale);
    if (texts?.[key] === undefined) throw new KeycloakResourceNotFoundError({ key });
    Reflect.deleteProperty(texts, key);
  }

  async logoutAll(realm?: string): Promise<Record<string, unknown>> {
    if (this.require(realm).representation.realm === this.store.realm) {
      for (const sessionId of this.store.sessions.keys()) this.store.endSession(sessionId);
    }
    return {};
  }

  async pushRevocation(realm?: string): Promise<Record<string, unknown>> {
    this.require(realm);
    return {};
  }

  async partialExport(options: PartialExportOptions = {}, realm?: string): Promise<KeycloakRealm> {
    const { representation } = this.require(realm);
    const clients = [...this.store.clients.values()].map((client) => ({ ...client.representation }));
    return { ...representation, ...(options.exportClients === true ? { clients } : {}) };
  }

  async partialImport(input: PartialImportInput, realm?: string): Promise<PartialImportResult> {
    this.require(realm);
    let added = 0;
    let skipped = 0;
    for (const user of input.users ?? []) {
      const username = typeof user['username'] === 'string' ? user['username'].toLowerCase() : '';
      const exists = [...this.store.users.values()].some((known) => known.representation.username === username);
      if (exists && input.ifResourceExists !== 'SKIP') throw new UserAlreadyExistsError({ username });
      if (exists) {
        skipped += 1;
        continue;
      }
      const id = `imported-${username}`;
      this.store.users.set(id, {
        representation: { ...user, id, username },
        password: undefined,
        temporaryPassword: false,
        realmRoles: new Set(),
        clientRoles: new Map(),
        groups: new Set(),
        failures: 0,
      });
      added += 1;
    }
    return { added, skipped, overwritten: 0 };
  }

  async deleteSession(sessionId: string, _offline?: boolean, realm?: string): Promise<void> {
    this.require(realm);
    if (!this.store.sessions.has(sessionId)) throw new KeycloakResourceNotFoundError({ sessionId });
    this.store.endSession(sessionId);
  }

  async testSmtpConnection(settings: Record<string, string>, realm?: string): Promise<void> {
    this.require(realm);
    throw new KeycloakBadRequestError({ host: settings['host'], reason: 'no SMTP server is reachable' });
  }

  async getUsersManagementPermissions(realm?: string): Promise<ManagementPermission> {
    return { ...this.require(realm).usersPermission };
  }

  async updateUsersManagementPermissions(input: ManagementPermission, realm?: string): Promise<ManagementPermission> {
    const target = this.require(realm);
    target.usersPermission = { ...target.usersPermission, ...input };
    return { ...target.usersPermission };
  }

  private require(name: string = this.store.realm): MockRealm {
    const realm = this.store.realmState.find(name);
    if (realm === undefined) throw new KeycloakResourceNotFoundError({ realm: name });
    return realm;
  }
}
