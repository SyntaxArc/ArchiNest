import { randomUUID } from 'node:crypto';
import { KeycloakBadRequestError, KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import { matches, page } from '../../mocks/mock-store.js';
import type { MockStore } from '../../mocks/mock-store.js';
import type { MockIdentityProvider } from '../../mocks/stores/identity-state.js';
import { IdentityProvidersPort } from './identity-providers.port.js';
import type {
  IdentityProviderInput,
  IdentityProviderMapperInput,
  IdentityProviderQuery,
  KeycloakIdentityProvider,
  KeycloakIdentityProviderMapper,
} from './identity-providers.types.js';
import type { ManagementPermission } from '../shared/management-permission.types.js';

const PROVIDER_TYPES = ['oidc', 'keycloak-oidc', 'saml', 'google', 'github', 'microsoft'];

export class IdentityProvidersMock extends IdentityProvidersPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async list(query?: IdentityProviderQuery): Promise<KeycloakIdentityProvider[]> {
    const providers = [...this.store.identity.providers.values()]
      .map(({ representation }) => ({ ...representation }))
      .filter((provider) => matches(provider.alias, query?.search, false));
    return page(providers, query?.first, query?.max);
  }

  async get(alias: string): Promise<KeycloakIdentityProvider> {
    return { ...this.require(alias).representation };
  }

  async create(input: IdentityProviderInput): Promise<string> {
    if (this.store.identity.providers.has(input.alias)) throw new KeycloakResourceExistsError({ alias: input.alias });
    if (input.providerId !== undefined && !PROVIDER_TYPES.includes(input.providerId)) {
      throw new KeycloakBadRequestError({ providerId: input.providerId });
    }
    const internalId: string = randomUUID();
    this.store.identity.providers.set(input.alias, {
      representation: { enabled: true, ...input, internalId },
      mappers: new Map(),
      permissions: { enabled: false },
    });
    return internalId;
  }

  async update(alias: string, input: Partial<IdentityProviderInput>): Promise<void> {
    const provider = this.require(alias);
    provider.representation = { ...provider.representation, ...input, alias };
  }

  async delete(alias: string): Promise<void> {
    this.require(alias);
    this.store.identity.providers.delete(alias);
    for (const organization of this.store.organization.organizations.values()) organization.identityProviders.delete(alias);
  }

  async export(alias: string): Promise<unknown> {
    return { ...this.require(alias).representation };
  }

  async getManagementPermissions(alias: string): Promise<ManagementPermission> {
    return { ...this.require(alias).permissions };
  }

  async updateManagementPermissions(alias: string, input: ManagementPermission): Promise<ManagementPermission> {
    const provider = this.require(alias);
    provider.permissions = { ...provider.permissions, ...input };
    return { ...provider.permissions };
  }

  async listMapperTypes(alias: string): Promise<Record<string, unknown>> {
    this.require(alias);
    return { 'hardcoded-attribute-idp-mapper': {}, 'oidc-hardcoded-role-idp-mapper': {}, 'oidc-username-idp-mapper': {} };
  }

  async listMappers(alias: string): Promise<KeycloakIdentityProviderMapper[]> {
    return [...this.require(alias).mappers.values()].map((mapper) => ({ ...mapper }));
  }

  async getMapper(alias: string, mapperId: string): Promise<KeycloakIdentityProviderMapper> {
    const mapper = this.require(alias).mappers.get(mapperId);
    if (mapper === undefined) throw new KeycloakResourceNotFoundError({ mapperId });
    return { ...mapper };
  }

  async createMapper(alias: string, input: IdentityProviderMapperInput): Promise<string> {
    const provider = this.require(alias);
    if ([...provider.mappers.values()].some((mapper) => mapper.name === input.name)) {
      throw new KeycloakResourceExistsError({ name: input.name });
    }
    const id: string = randomUUID();
    provider.mappers.set(id, { identityProviderAlias: alias, ...input, id });
    return id;
  }

  async updateMapper(alias: string, mapperId: string, input: Partial<IdentityProviderMapperInput>): Promise<void> {
    const current = await this.getMapper(alias, mapperId);
    this.require(alias).mappers.set(mapperId, { ...current, ...input, id: mapperId });
  }

  async deleteMapper(alias: string, mapperId: string): Promise<void> {
    await this.getMapper(alias, mapperId);
    this.require(alias).mappers.delete(mapperId);
  }

  async reloadKeys(alias: string): Promise<boolean> {
    this.require(alias);
    return false;
  }

  async getProviderFactory(providerId: string): Promise<Record<string, unknown>> {
    if (!PROVIDER_TYPES.includes(providerId)) throw new KeycloakResourceNotFoundError({ providerId });
    return { id: providerId, name: providerId };
  }

  async importConfig(input: Record<string, unknown>): Promise<Record<string, string>> {
    return { authorizationUrl: typeof input['fromUrl'] === 'string' ? input['fromUrl'] : '' };
  }

  private require(alias: string): MockIdentityProvider {
    const provider = this.store.identity.providers.get(alias);
    if (provider === undefined) throw new KeycloakResourceNotFoundError({ alias });
    return provider;
  }
}
