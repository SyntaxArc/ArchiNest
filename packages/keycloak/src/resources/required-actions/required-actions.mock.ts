import { KeycloakInsufficientPermissionsError, KeycloakResourceNotFoundError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import { RequiredActionsPort } from './required-actions.port.js';
import type {
  ExecuteActionsEmailOptions,
  RequiredActionProvider,
  SendVerifyEmailOptions,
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

  private requireEmail(userId: string): void {
    const user = this.store.requireUser(userId);
    if (user.representation.email === undefined) {
      throw new KeycloakInsufficientPermissionsError({ reason: 'user has no email address' });
    }
  }
}
