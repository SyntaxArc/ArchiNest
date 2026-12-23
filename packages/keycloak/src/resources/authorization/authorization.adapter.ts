import { adminGet } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { authzPath } from './authorization-path.js';
import { AuthorizationPort } from './authorization.port.js';
import type { AuthzEvaluationRequest, AuthzEvaluationResponse, AuthzSettings } from './authorization.types.js';

export class AuthorizationAdapter extends AuthorizationPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  getSettings(clientUuid: string): Promise<AuthzSettings> {
    return adminGet(this.connection, authzPath(clientUuid, '/settings'));
  }

  async updateSettings(clientUuid: string, settings: AuthzSettings): Promise<void> {
    await this.connection.admin('PUT', authzPath(clientUuid), { json: settings });
  }

  async importConfig(clientUuid: string, settings: AuthzSettings): Promise<void> {
    await this.connection.admin('POST', authzPath(clientUuid, '/import'), { json: settings });
  }

  async evaluatePolicies(clientUuid: string, request: AuthzEvaluationRequest): Promise<AuthzEvaluationResponse> {
    return this.evaluate(authzPath(clientUuid, '/policy/evaluate'), request);
  }

  async evaluatePermissions(clientUuid: string, request: AuthzEvaluationRequest): Promise<AuthzEvaluationResponse> {
    return this.evaluate(authzPath(clientUuid, '/permission/evaluate'), request);
  }

  private async evaluate(path: string, request: AuthzEvaluationRequest): Promise<AuthzEvaluationResponse> {
    const response = await this.connection.admin('POST', path, { json: request });
    return response.data as AuthzEvaluationResponse;
  }
}
