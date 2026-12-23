import { adminGet, adminList } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { asRecord, createdId, segment } from '../../internal/payload.js';
import { IdentityProvidersPort } from './identity-providers.port.js';
import type {
  IdentityProviderInput,
  IdentityProviderMapperInput,
  IdentityProviderQuery,
  KeycloakIdentityProvider,
  KeycloakIdentityProviderMapper,
} from './identity-providers.types.js';
import type { ManagementPermission } from '../shared/management-permission.types.js';

const INSTANCES = '/identity-provider/instances';

function at(alias: string): string {
  return `${INSTANCES}/${segment(alias)}`;
}

export class IdentityProvidersAdapter extends IdentityProvidersPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  list(query?: IdentityProviderQuery): Promise<KeycloakIdentityProvider[]> {
    return adminList(this.connection, INSTANCES, query);
  }

  get(alias: string): Promise<KeycloakIdentityProvider> {
    return adminGet(this.connection, at(alias));
  }

  async create(input: IdentityProviderInput): Promise<string> {
    await this.connection.admin('POST', INSTANCES, { json: input, creating: true });
    return (await this.get(input.alias)).internalId ?? '';
  }

  async update(alias: string, input: Partial<IdentityProviderInput>): Promise<void> {
    const current = await this.get(alias);
    await this.connection.admin('PUT', at(alias), { json: { ...current, ...input } });
  }

  async delete(alias: string): Promise<void> {
    await this.connection.admin('DELETE', at(alias));
  }

  export(alias: string, format?: string): Promise<unknown> {
    return adminGet(this.connection, `${at(alias)}/export`, format === undefined ? undefined : { format });
  }

  getManagementPermissions(alias: string): Promise<ManagementPermission> {
    return adminGet(this.connection, `${at(alias)}/management/permissions`);
  }

  async updateManagementPermissions(alias: string, input: ManagementPermission): Promise<ManagementPermission> {
    const response = await this.connection.admin('PUT', `${at(alias)}/management/permissions`, { json: input });
    return response.data as ManagementPermission;
  }

  async listMapperTypes(alias: string): Promise<Record<string, unknown>> {
    return asRecord(await adminGet(this.connection, `${at(alias)}/mapper-types`));
  }

  listMappers(alias: string): Promise<KeycloakIdentityProviderMapper[]> {
    return adminList(this.connection, `${at(alias)}/mappers`);
  }

  getMapper(alias: string, mapperId: string): Promise<KeycloakIdentityProviderMapper> {
    return adminGet(this.connection, `${at(alias)}/mappers/${segment(mapperId)}`);
  }

  async createMapper(alias: string, input: IdentityProviderMapperInput): Promise<string> {
    const json = { identityProviderAlias: alias, ...input };
    const response = await this.connection.admin('POST', `${at(alias)}/mappers`, { json, creating: true });
    return createdId(response);
  }

  async updateMapper(alias: string, mapperId: string, input: Partial<IdentityProviderMapperInput>): Promise<void> {
    const current = await this.getMapper(alias, mapperId);
    await this.connection.admin('PUT', `${at(alias)}/mappers/${segment(mapperId)}`, { json: { ...current, ...input } });
  }

  async deleteMapper(alias: string, mapperId: string): Promise<void> {
    await this.connection.admin('DELETE', `${at(alias)}/mappers/${segment(mapperId)}`);
  }

  async reloadKeys(alias: string): Promise<boolean> {
    return (await adminGet<unknown>(this.connection, `${at(alias)}/reload-keys`)) === true;
  }

  async getProviderFactory(providerId: string): Promise<Record<string, unknown>> {
    return asRecord(await adminGet(this.connection, `/identity-provider/providers/${segment(providerId)}`));
  }

  async importConfig(input: Record<string, unknown>): Promise<Record<string, string>> {
    const response = await this.connection.admin('POST', '/identity-provider/import-config', { json: input });
    return response.data as Record<string, string>;
  }
}
