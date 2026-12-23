import { KeycloakResourceExistsError } from '@archinest/core';
import type { AdminRequest, KeycloakConnection } from '../../internal/keycloak.connection.js';
import { asArray, asRecord, segment } from '../../internal/payload.js';
import type { KeycloakGroup } from '../groups/groups.types.js';
import type { ManagementPermission } from '../shared/management-permission.types.js';
import { RealmsPort } from './realms.port.js';
import type { KeycloakRealm, PartialExportOptions, PartialImportInput, PartialImportResult, RealmCreation, RealmKey, RealmKeys } from './realms.types.js';

export class RealmsAdapter extends RealmsPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  async list(briefRepresentation?: boolean): Promise<KeycloakRealm[]> {
    return asArray(await this.call('GET', '', { query: { briefRepresentation }, realm: '' }));
  }

  async create(input: KeycloakRealm, skipExists = true): Promise<RealmCreation> {
    try {
      const json = { enabled: true, displayName: input.realm, ...input };
      await this.call('POST', '', { json, creating: true, realm: '' });
    } catch (error) {
      if (skipExists && error instanceof KeycloakResourceExistsError) return { realm: input.realm, status: 'already_exists' };
      throw error;
    }
    return { realm: input.realm, status: 'created' };
  }

  async get(realm?: string): Promise<KeycloakRealm> {
    return (await this.call('GET', '', this.scope(realm))) as KeycloakRealm;
  }

  async update(input: Partial<KeycloakRealm>, realm?: string): Promise<void> {
    await this.call('PUT', '', { json: input, ...this.scope(realm) });
  }

  async delete(realm: string): Promise<void> {
    await this.call('DELETE', '', { realm });
  }

  async getKeys(realm?: string): Promise<RealmKeys> {
    const body = asRecord(await this.call('GET', '/keys', this.scope(realm)));
    return { active: asRecord(body['active']) as Record<string, string>, keys: asArray<RealmKey>(body['keys']) };
  }

  async listKeys(realm?: string): Promise<RealmKey[]> {
    return asArray<RealmKey>(asRecord(await this.call('GET', '/keys', this.scope(realm)))['keys']);
  }

  async getClientSessionStats(realm?: string): Promise<Record<string, unknown>[]> {
    return asArray(await this.call('GET', '/client-session-stats', this.scope(realm)));
  }

  async listCredentialRegistrators(realm?: string): Promise<string[]> {
    return asArray(await this.call('GET', '/credential-registrators', this.scope(realm)));
  }

  async listDefaultGroups(realm?: string): Promise<KeycloakGroup[]> {
    return asArray(await this.call('GET', '/default-groups', this.scope(realm)));
  }

  async addDefaultGroup(groupId: string, realm?: string): Promise<void> {
    await this.call('PUT', `/default-groups/${segment(groupId)}`, this.scope(realm));
  }

  async removeDefaultGroup(groupId: string, realm?: string): Promise<void> {
    await this.call('DELETE', `/default-groups/${segment(groupId)}`, this.scope(realm));
  }

  async listLocales(realm?: string): Promise<string[]> {
    return asArray(await this.call('GET', '/localization', this.scope(realm)));
  }

  async getLocalizationTexts(locale: string, realm?: string): Promise<Record<string, string>> {
    return asRecord(await this.call('GET', `/localization/${segment(locale)}`, this.scope(realm))) as Record<string, string>;
  }

  async updateLocalizationTexts(locale: string, texts: Record<string, string>, realm?: string): Promise<void> {
    await this.call('POST', `/localization/${segment(locale)}`, { json: texts, ...this.scope(realm) });
  }

  async deleteLocalization(locale: string, realm?: string): Promise<void> {
    await this.call('DELETE', `/localization/${segment(locale)}`, this.scope(realm));
  }

  async deleteLocalizationText(locale: string, key: string, realm?: string): Promise<void> {
    await this.call('DELETE', `/localization/${segment(locale)}/${segment(key)}`, this.scope(realm));
  }

  async logoutAll(realm?: string): Promise<Record<string, unknown>> {
    return asRecord(await this.call('POST', '/logout-all', this.scope(realm)));
  }

  async pushRevocation(realm?: string): Promise<Record<string, unknown>> {
    return asRecord(await this.call('POST', '/push-revocation', this.scope(realm)));
  }

  async partialExport(options: PartialExportOptions = {}, realm?: string): Promise<KeycloakRealm> {
    const query = { exportClients: options.exportClients, exportGroupsAndRoles: options.exportGroupsAndRoles };
    return (await this.call('POST', '/partial-export', { query, ...this.scope(realm) })) as KeycloakRealm;
  }

  async partialImport(input: PartialImportInput, realm?: string): Promise<PartialImportResult> {
    return asRecord(await this.call('POST', '/partialImport', { json: input, ...this.scope(realm) }));
  }

  async deleteSession(sessionId: string, offline?: boolean, realm?: string): Promise<void> {
    await this.call('DELETE', `/sessions/${segment(sessionId)}`, { query: { isOffline: offline }, ...this.scope(realm) });
  }

  async testSmtpConnection(settings: Record<string, string>, realm?: string): Promise<void> {
    await this.call('POST', '/testSMTPConnection', { json: settings, ...this.scope(realm) });
  }

  async getUsersManagementPermissions(realm?: string): Promise<ManagementPermission> {
    return (await this.call('GET', '/users-management-permissions', this.scope(realm))) as ManagementPermission;
  }

  async updateUsersManagementPermissions(input: ManagementPermission, realm?: string): Promise<ManagementPermission> {
    const request = { json: input, ...this.scope(realm) };
    return (await this.call('PUT', '/users-management-permissions', request)) as ManagementPermission;
  }

  private scope(realm: string | undefined): AdminRequest {
    return realm === undefined ? {} : { realm };
  }

  private async call(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, extra: AdminRequest): Promise<unknown> {
    return (await this.connection.admin(method, path, extra)).data;
  }
}
