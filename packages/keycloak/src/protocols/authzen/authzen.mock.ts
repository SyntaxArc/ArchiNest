import { KeycloakBadRequestError, KeycloakInvalidTokenError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import type { MockTokens } from '../../mocks/mock-tokens.js';
import { grantsFor, isAsked } from '../../mocks/stores/authz-evaluate.js';
import { AuthzenPort } from './authzen.port.js';
import type {
  AuthzenConfiguration,
  AuthzenEvaluation,
  AuthzenEvaluationRequest,
  AuthzenEvaluations,
  AuthzenEvaluationsRequest,
  AuthzenSubject,
} from './authzen.types.js';

export class AuthzenMock extends AuthzenPort {
  constructor(
    private readonly store: MockStore,
    private readonly tokens: MockTokens,
  ) {
    super();
  }

  async getConfiguration(): Promise<AuthzenConfiguration> {
    const base = `${this.store.issuer}/authzen/access/v1`;
    return {
      policy_decision_point: this.store.issuer,
      access_evaluation_endpoint: `${base}/evaluation`,
      access_evaluations_endpoint: `${base}/evaluations`,
    };
  }

  async evaluate(accessToken: string, request: AuthzenEvaluationRequest): Promise<AuthzenEvaluation> {
    const claims = await this.tokens.verifier.verify(accessToken).catch((error: unknown) => {
      throw new KeycloakInvalidTokenError(undefined, { cause: error });
    });
    return { decision: this.decide(String(claims['azp']), request) };
  }

  async evaluateMany(accessToken: string, request: AuthzenEvaluationsRequest): Promise<AuthzenEvaluations> {
    const { evaluations, options, ...shared } = request;
    const results: AuthzenEvaluation[] = [];
    for (const item of evaluations) {
      const { subject, resource, action } = { ...shared, ...item };
      if (subject === undefined || resource === undefined || action === undefined) {
        throw new KeycloakBadRequestError({ reason: 'evaluation is missing subject, resource or action' });
      }
      const result = await this.evaluate(accessToken, { subject, resource, action });
      results.push(result);
      if (options?.evaluations_semantic === 'deny_on_first_deny' && !result.decision) break;
      if (options?.evaluations_semantic === 'permit_on_first_permit' && result.decision) break;
    }
    return { evaluations: results };
  }

  private decide(clientId: string, { subject, resource, action }: AuthzenEvaluationRequest): boolean {
    const userId = this.userId(subject);
    if (userId === undefined) return false;
    return isAsked(grantsFor(this.store, clientId, userId), { resource: resource.id, scope: action.name });
  }

  private userId({ id }: AuthzenSubject): string | undefined {
    const value = id.replace(/^(id|username|email):/, '');
    const user = [...this.store.users.values()].find(({ representation }) =>
      [representation.id, representation.username, representation.email].includes(value),
    );
    return user?.representation.id;
  }
}
