import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { AuthzenPort } from './authzen.port.js';
import type {
  AuthzenConfiguration,
  AuthzenEvaluation,
  AuthzenEvaluationRequest,
  AuthzenEvaluations,
  AuthzenEvaluationsRequest,
} from './authzen.types.js';

export class AuthzenAdapter extends AuthzenPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  async getConfiguration(): Promise<AuthzenConfiguration> {
    const path = `${this.connection.realmPath}/.well-known/authzen-configuration`;
    const response = await this.connection.request({ method: 'GET', path, kind: 'other' });
    return response.data as AuthzenConfiguration;
  }

  async evaluate(accessToken: string, request: AuthzenEvaluationRequest): Promise<AuthzenEvaluation> {
    return (await this.post('evaluation', accessToken, request)) as AuthzenEvaluation;
  }

  async evaluateMany(accessToken: string, request: AuthzenEvaluationsRequest): Promise<AuthzenEvaluations> {
    return (await this.post('evaluations', accessToken, request)) as AuthzenEvaluations;
  }

  private async post(endpoint: string, bearer: string, json: unknown): Promise<unknown> {
    const path = `${this.connection.realmPath}/authzen/access/v1/${endpoint}`;
    const response = await this.connection.request({ method: 'POST', path, kind: 'other', bearer, json });
    return response.data;
  }
}
