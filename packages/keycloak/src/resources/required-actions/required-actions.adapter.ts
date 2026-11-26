import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { asArray, asRecord, segment } from '../../internal/payload.js';
import type { UsersPort } from '../users/users.port.js';
import { RequiredActionsPort } from './required-actions.port.js';
import type {
  ExecuteActionsEmailOptions,
  RequiredActionProvider,
  SendVerifyEmailOptions,
  UpdateRequiredActionProviderInput,
} from './required-actions.types.js';

export class RequiredActionsAdapter extends RequiredActionsPort {
  constructor(
    private readonly connection: KeycloakConnection,
    private readonly users: UsersPort,
  ) {
    super();
  }

  async setForUser(userId: string, actions: readonly string[]): Promise<void> {
    await this.users.update(userId, { requiredActions: [...actions] });
  }

  async addForUser(userId: string, actions: readonly string[]): Promise<void> {
    const user = await this.users.get(userId);
    const merged = [...new Set([...(user.requiredActions ?? []), ...actions])];
    await this.setForUser(userId, merged);
  }

  async listProviders(): Promise<RequiredActionProvider[]> {
    const response = await this.connection.admin('GET', '/authentication/required-actions');
    return asArray<RequiredActionProvider>(response.data);
  }

  async updateProvider(alias: string, input: UpdateRequiredActionProviderInput): Promise<void> {
    const current = await this.connection.admin('GET', `/authentication/required-actions/${segment(alias)}`);
    await this.connection.admin('PUT', `/authentication/required-actions/${segment(alias)}`, {
      json: { ...asRecord(current.data), ...input },
    });
  }

  async executeActionsEmail(
    userId: string,
    actions: readonly string[],
    options: ExecuteActionsEmailOptions = {},
  ): Promise<void> {
    await this.connection.admin('PUT', `/users/${segment(userId)}/execute-actions-email`, {
      query: { client_id: options.clientId, redirect_uri: options.redirectUri, lifespan: options.lifespanSeconds },
      json: [...actions],
    });
  }

  async sendVerifyEmail(userId: string, options: SendVerifyEmailOptions = {}): Promise<void> {
    await this.connection.admin('PUT', `/users/${segment(userId)}/send-verify-email`, {
      query: { client_id: options.clientId, redirect_uri: options.redirectUri },
    });
  }
}
