import type { ComponentTypeProperty } from '../components/components.types.js';
import type { AuthenticatorConfig, AuthenticatorConfigInfo, AuthenticatorProvider } from './authenticators.types.js';

export abstract class AuthenticatorsPort {
  abstract listProviders(): Promise<AuthenticatorProvider[]>;
  abstract listClientProviders(): Promise<AuthenticatorProvider[]>;
  abstract listFormActionProviders(): Promise<AuthenticatorProvider[]>;
  abstract listFormProviders(): Promise<AuthenticatorProvider[]>;
  abstract getPerClientConfigDescription(): Promise<Record<string, ComponentTypeProperty[]>>;
  abstract getConfigDescription(providerId: string): Promise<AuthenticatorConfigInfo>;
  abstract createConfig(executionId: string, config: AuthenticatorConfig): Promise<string>;
  abstract getConfig(configId: string): Promise<AuthenticatorConfig>;
  abstract getExecutionConfig(executionId: string, configId: string): Promise<AuthenticatorConfig>;
  abstract updateConfig(configId: string, config: AuthenticatorConfig): Promise<void>;
  abstract deleteConfig(configId: string): Promise<void>;
}
