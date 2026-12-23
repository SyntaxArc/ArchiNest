import { KeycloakInsufficientPermissionsError, KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import { RequiredActionsPort } from './required-actions.port.js';
import type {
  ExecuteActionsEmailOptions,
  RequiredActionProvider,
  SendVerifyEmailOptions,
  RequiredActionConfig,
  UnregisteredRequiredAction,
  UpdateRequiredActionProviderInput,
} from './required-actions.types.js';

export class RequiredActionsMock extends RequiredActionsPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async setForUser(userId: string, actions: readonly string[]): Promise<void> {
    this.store.requireUser(userId).representation.requiredActions = [...actions];
  }

  async addForUser(userId: string, actions: readonly string[]): Promise<void> {
    const user = this.store.requireUser(userId);
    user.representation.requiredActions = [...new Set([...(user.representation.requiredActions ?? []), ...actions])];
  }

  async listProviders(): Promise<RequiredActionProvider[]> {
    return [...this.store.requiredActionProviders.values()].map((provider) => ({ ...provider }));
  }

  async updateProvider(alias: string, input: UpdateRequiredActionProviderInput): Promise<void> {
    const provider = this.store.requiredActionProviders.get(alias);
    if (provider === undefined) throw new KeycloakResourceNotFoundError({ alias });
    this.store.requiredActionProviders.set(alias, { ...provider, ...input });
  }

  async executeActionsEmail(
    userId: string,
    actions: readonly string[],
    _options?: ExecuteActionsEmailOptions,
  ): Promise<void> {
    this.requireEmail(userId);
    this.store.sentEmails.push({ userId, kind: 'execute-actions', actions: [...actions] });
  }

  async sendVerifyEmail(userId: string, _options?: SendVerifyEmailOptions): Promise<void> {
    this.requireEmail(userId);
    this.store.sentEmails.push({ userId, kind: 'verify-email', actions: ['VERIFY_EMAIL'] });
  }

  async getProvider(alias: string): Promise<RequiredActionProvider> {
    return { ...this.provider(alias) };
  }

  async deleteProvider(alias: string): Promise<void> {
    this.provider(alias);
    this.store.requiredActionProviders.delete(alias);
    this.store.requiredActionConfigs.delete(alias);
  }

  async registerProvider(providerId: string, name: string): Promise<void> {
    if (this.store.requiredActionProviders.has(providerId)) throw new KeycloakResourceExistsError({ providerId });
    const priority = this.ordered().reduce((highest, provider) => Math.max(highest, provider.priority ?? 0), 0) + 1;
    this.store.requiredActionProviders.set(providerId, {
      alias: providerId,
      providerId,
      name,
      enabled: true,
      defaultAction: false,
      priority,
    });
  }

  async listUnregisteredProviders(): Promise<UnregisteredRequiredAction[]> {
    return ['VERIFY_EMAIL', 'UPDATE_PASSWORD', 'UPDATE_PROFILE', 'CONFIGURE_TOTP', 'TERMS_AND_CONDITIONS', 'delete_account']
      .filter((providerId) => !this.store.requiredActionProviders.has(providerId))
      .map((providerId) => ({ providerId, name: providerId }));
  }

  async raiseProviderPriority(alias: string): Promise<void> {
    this.swap(alias, -1);
  }

  async lowerProviderPriority(alias: string): Promise<void> {
    this.swap(alias, 1);
  }

  async getProviderConfig(alias: string): Promise<RequiredActionConfig> {
    this.provider(alias);
    return structuredClone(this.store.requiredActionConfigs.get(alias) ?? { config: {} });
  }

  async updateProviderConfig(alias: string, config: RequiredActionConfig): Promise<void> {
    this.provider(alias);
    this.store.requiredActionConfigs.set(alias, structuredClone(config));
  }

  async deleteProviderConfig(alias: string): Promise<void> {
    this.provider(alias);
    this.store.requiredActionConfigs.delete(alias);
  }

  async getProviderConfigDescription(alias: string): Promise<Record<string, unknown>> {
    this.provider(alias);
    return { properties: [{ name: 'max_auth_age', type: 'String' }] };
  }

  private provider(alias: string): RequiredActionProvider {
    const provider = this.store.requiredActionProviders.get(alias);
    if (provider === undefined) throw new KeycloakResourceNotFoundError({ alias });
    return provider;
  }

  private ordered(): RequiredActionProvider[] {
    return [...this.store.requiredActionProviders.values()].toSorted((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
  }

  private swap(alias: string, offset: number): void {
    this.provider(alias);
    const ordered = this.ordered();
    const index = ordered.findIndex((provider) => provider.alias === alias);
    const other = ordered[index + offset];
    const current = ordered[index];
    if (other === undefined || current === undefined) return;
    ordered[index] = other;
    ordered[index + offset] = current;
    ordered.forEach((provider, position) => {
      provider.priority = position;
    });
  }

  private requireEmail(userId: string): void {
    const user = this.store.requireUser(userId);
    if (user.representation.email === undefined) {
      throw new KeycloakInsufficientPermissionsError({ reason: 'user has no email address' });
    }
  }
}
