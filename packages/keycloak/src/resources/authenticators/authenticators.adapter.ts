import { adminCreate, adminGet, adminList } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { segment } from '../../internal/payload.js';
import type { ComponentTypeProperty } from '../components/components.types.js';
import { AuthenticatorsPort } from './authenticators.port.js';
import type { AuthenticatorConfig, AuthenticatorConfigInfo, AuthenticatorProvider } from './authenticators.types.js';

const BASE = '/authentication';

export class AuthenticatorsAdapter extends AuthenticatorsPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  listProviders(): Promise<AuthenticatorProvider[]> {
    return adminList(this.connection, `${BASE}/authenticator-providers`);
  }

  listClientProviders(): Promise<AuthenticatorProvider[]> {
    return adminList(this.connection, `${BASE}/client-authenticator-providers`);
  }

  listFormActionProviders(): Promise<AuthenticatorProvider[]> {
    return adminList(this.connection, `${BASE}/form-action-providers`);
  }

  listFormProviders(): Promise<AuthenticatorProvider[]> {
    return adminList(this.connection, `${BASE}/form-providers`);
  }

  getPerClientConfigDescription(): Promise<Record<string, ComponentTypeProperty[]>> {
    return adminGet(this.connection, `${BASE}/per-client-config-description`);
  }

  getConfigDescription(providerId: string): Promise<AuthenticatorConfigInfo> {
    return adminGet(this.connection, `${BASE}/config-description/${segment(providerId)}`);
  }

  createConfig(executionId: string, config: AuthenticatorConfig): Promise<string> {
    return adminCreate(this.connection, `${BASE}/executions/${segment(executionId)}/config`, config);
  }

  getConfig(configId: string): Promise<AuthenticatorConfig> {
    return adminGet(this.connection, `${BASE}/config/${segment(configId)}`);
  }

  getExecutionConfig(executionId: string, configId: string): Promise<AuthenticatorConfig> {
    return adminGet(this.connection, `${BASE}/executions/${segment(executionId)}/config/${segment(configId)}`);
  }

  async updateConfig(configId: string, config: AuthenticatorConfig): Promise<void> {
    await this.connection.admin('PUT', `${BASE}/config/${segment(configId)}`, { json: config });
  }

  async deleteConfig(configId: string): Promise<void> {
    await this.connection.admin('DELETE', `${BASE}/config/${segment(configId)}`);
  }
}
