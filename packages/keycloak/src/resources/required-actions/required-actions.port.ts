import type {
  ExecuteActionsEmailOptions,
  RequiredActionProvider,
  SendVerifyEmailOptions,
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

  sendPasswordResetEmail(userId: string, options?: ExecuteActionsEmailOptions): Promise<void> {
    return this.executeActionsEmail(userId, ['UPDATE_PASSWORD'], options);
  }
}
