import { randomUUID } from 'node:crypto';
import { KeycloakResourceNotFoundError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import type { ComponentTypeProperty } from '../components/components.types.js';
import { AuthenticatorsPort } from './authenticators.port.js';
import type { AuthenticatorConfig, AuthenticatorConfigInfo, AuthenticatorProvider } from './authenticators.types.js';

function providers(...ids: string[]): AuthenticatorProvider[] {
  return ids.map((id) => ({ id, displayName: id }));
}

export class AuthenticatorsMock extends AuthenticatorsPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async listProviders(): Promise<AuthenticatorProvider[]> {
    return providers('auth-cookie', 'auth-username-password-form', 'auth-otp-form', 'identity-provider-redirector');
  }

  async listClientProviders(): Promise<AuthenticatorProvider[]> {
    return providers('client-secret', 'client-jwt', 'client-secret-jwt', 'client-x509');
  }

  async listFormActionProviders(): Promise<AuthenticatorProvider[]> {
    return providers('registration-user-creation', 'registration-password-action');
  }

  async listFormProviders(): Promise<AuthenticatorProvider[]> {
    return providers('registration-page-form');
  }

  async getPerClientConfigDescription(): Promise<Record<string, ComponentTypeProperty[]>> {
    return Object.fromEntries((await this.listClientProviders()).map(({ id }) => [id ?? '', []]));
  }

  async getConfigDescription(providerId: string): Promise<AuthenticatorConfigInfo> {
    const known = (await this.listProviders()).some((provider) => provider.id === providerId);
    if (!known) throw new KeycloakResourceNotFoundError({ providerId });
    return { providerId, name: providerId, properties: [] };
  }

  async createConfig(executionId: string, config: AuthenticatorConfig): Promise<string> {
    const execution = this.store.authentication.executions.get(executionId);
    if (execution === undefined) throw new KeycloakResourceNotFoundError({ executionId });
    const id: string = randomUUID();
    this.store.authentication.configs.set(id, { ...structuredClone(config), id });
    execution.authenticatorConfig = id;
    return id;
  }

  async getConfig(configId: string): Promise<AuthenticatorConfig> {
    return structuredClone(this.require(configId));
  }

  async getExecutionConfig(executionId: string, configId: string): Promise<AuthenticatorConfig> {
    if (this.store.authentication.executions.get(executionId)?.authenticatorConfig !== configId) {
      throw new KeycloakResourceNotFoundError({ executionId, configId });
    }
    return this.getConfig(configId);
  }

  async updateConfig(configId: string, config: AuthenticatorConfig): Promise<void> {
    const current = this.require(configId);
    this.store.authentication.configs.set(configId, { ...current, ...structuredClone(config), id: configId });
  }

  async deleteConfig(configId: string): Promise<void> {
    this.require(configId);
    this.store.authentication.configs.delete(configId);
    for (const execution of this.store.authentication.executions.values()) {
      if (execution.authenticatorConfig === configId) delete execution.authenticatorConfig;
    }
  }

  private require(configId: string): AuthenticatorConfig {
    const config = this.store.authentication.configs.get(configId);
    if (config === undefined) throw new KeycloakResourceNotFoundError({ configId });
    return config;
  }
}
