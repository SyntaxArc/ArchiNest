import type {
  ExecuteActionsEmailOptions,
  RequiredActionProvider,
  SendVerifyEmailOptions,
  RequiredActionConfig,
  UnregisteredRequiredAction,
  UpdateRequiredActionProviderInput,
} from './required-actions.types.js';

export abstract class RequiredActionsPort {
  abstract setForUser(userId: string, actions: readonly string[]): Promise<void>;
  abstract addForUser(userId: string, actions: readonly string[]): Promise<void>;
  abstract listProviders(): Promise<RequiredActionProvider[]>;
  abstract updateProvider(alias: string, input: UpdateRequiredActionProviderInput): Promise<void>;
  abstract executeActionsEmail(
    userId: string,
    actions: readonly string[],
    options?: ExecuteActionsEmailOptions,
  ): Promise<void>;
  abstract sendVerifyEmail(userId: string, options?: SendVerifyEmailOptions): Promise<void>;

  abstract getProvider(alias: string): Promise<RequiredActionProvider>;
  abstract deleteProvider(alias: string): Promise<void>;
  abstract registerProvider(providerId: string, name: string): Promise<void>;
  abstract listUnregisteredProviders(): Promise<UnregisteredRequiredAction[]>;
  abstract raiseProviderPriority(alias: string): Promise<void>;
  abstract lowerProviderPriority(alias: string): Promise<void>;
  abstract getProviderConfig(alias: string): Promise<RequiredActionConfig>;
  abstract updateProviderConfig(alias: string, config: RequiredActionConfig): Promise<void>;
  abstract deleteProviderConfig(alias: string): Promise<void>;
  abstract getProviderConfigDescription(alias: string): Promise<Record<string, unknown>>;

  sendPasswordResetEmail(userId: string, options?: ExecuteActionsEmailOptions): Promise<void> {
    return this.executeActionsEmail(userId, ['UPDATE_PASSWORD'], options);
  }
}
