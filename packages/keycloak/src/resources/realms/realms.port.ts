import type { KeycloakGroup } from '../groups/groups.types.js';
import type { ManagementPermission } from '../shared/management-permission.types.js';
import type { KeycloakRealm, PartialExportOptions, PartialImportInput, PartialImportResult, RealmCreation, RealmKey, RealmKeys } from './realms.types.js';

export abstract class RealmsPort {
  abstract list(briefRepresentation?: boolean): Promise<KeycloakRealm[]>;
  abstract create(input: KeycloakRealm, skipExists?: boolean): Promise<RealmCreation>;
  abstract get(realm?: string): Promise<KeycloakRealm>;
  abstract update(input: Partial<KeycloakRealm>, realm?: string): Promise<void>;
  abstract delete(realm: string): Promise<void>;
  abstract getKeys(realm?: string): Promise<RealmKeys>;
  abstract listKeys(realm?: string): Promise<RealmKey[]>;
  abstract getClientSessionStats(realm?: string): Promise<Record<string, unknown>[]>;
  abstract listCredentialRegistrators(realm?: string): Promise<string[]>;
  abstract listDefaultGroups(realm?: string): Promise<KeycloakGroup[]>;
  abstract addDefaultGroup(groupId: string, realm?: string): Promise<void>;
  abstract removeDefaultGroup(groupId: string, realm?: string): Promise<void>;
  abstract listLocales(realm?: string): Promise<string[]>;
  abstract getLocalizationTexts(locale: string, realm?: string): Promise<Record<string, string>>;
  abstract updateLocalizationTexts(locale: string, texts: Record<string, string>, realm?: string): Promise<void>;
  abstract deleteLocalization(locale: string, realm?: string): Promise<void>;
  abstract deleteLocalizationText(locale: string, key: string, realm?: string): Promise<void>;
  abstract logoutAll(realm?: string): Promise<Record<string, unknown>>;
  abstract pushRevocation(realm?: string): Promise<Record<string, unknown>>;
  abstract partialExport(options?: PartialExportOptions, realm?: string): Promise<KeycloakRealm>;
  abstract partialImport(input: PartialImportInput, realm?: string): Promise<PartialImportResult>;
  abstract deleteSession(sessionId: string, offline?: boolean, realm?: string): Promise<void>;
  abstract testSmtpConnection(settings: Record<string, string>, realm?: string): Promise<void>;
  abstract getUsersManagementPermissions(realm?: string): Promise<ManagementPermission>;
  abstract updateUsersManagementPermissions(input: ManagementPermission, realm?: string): Promise<ManagementPermission>;
}
