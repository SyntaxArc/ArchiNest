import type {
  IdentityProviderInput,
  IdentityProviderMapperInput,
  IdentityProviderQuery,
  KeycloakIdentityProvider,
  KeycloakIdentityProviderMapper,
} from './identity-providers.types.js';
import type { ManagementPermission } from '../shared/management-permission.types.js';

export abstract class IdentityProvidersPort {
  abstract list(query?: IdentityProviderQuery): Promise<KeycloakIdentityProvider[]>;
  abstract get(alias: string): Promise<KeycloakIdentityProvider>;
  abstract create(input: IdentityProviderInput): Promise<string>;
  abstract update(alias: string, input: Partial<IdentityProviderInput>): Promise<void>;
  abstract delete(alias: string): Promise<void>;
  abstract export(alias: string, format?: string): Promise<unknown>;
  abstract getManagementPermissions(alias: string): Promise<ManagementPermission>;
  abstract updateManagementPermissions(alias: string, input: ManagementPermission): Promise<ManagementPermission>;
  abstract listMapperTypes(alias: string): Promise<Record<string, unknown>>;
  abstract listMappers(alias: string): Promise<KeycloakIdentityProviderMapper[]>;
  abstract getMapper(alias: string, mapperId: string): Promise<KeycloakIdentityProviderMapper>;
  abstract createMapper(alias: string, input: IdentityProviderMapperInput): Promise<string>;
  abstract updateMapper(alias: string, mapperId: string, input: Partial<IdentityProviderMapperInput>): Promise<void>;
  abstract deleteMapper(alias: string, mapperId: string): Promise<void>;
  abstract reloadKeys(alias: string): Promise<boolean>;
  abstract getProviderFactory(providerId: string): Promise<Record<string, unknown>>;
  abstract importConfig(input: Record<string, unknown>): Promise<Record<string, string>>;
}
