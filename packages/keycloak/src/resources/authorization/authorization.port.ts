import type { AuthzEvaluationRequest, AuthzEvaluationResponse, AuthzSettings } from './authorization.types.js';

export abstract class AuthorizationPort {
  abstract getSettings(clientUuid: string): Promise<AuthzSettings>;
  abstract updateSettings(clientUuid: string, settings: AuthzSettings): Promise<void>;
  abstract importConfig(clientUuid: string, settings: AuthzSettings): Promise<void>;
  abstract evaluatePolicies(clientUuid: string, request: AuthzEvaluationRequest): Promise<AuthzEvaluationResponse>;
  abstract evaluatePermissions(clientUuid: string, request: AuthzEvaluationRequest): Promise<AuthzEvaluationResponse>;
}
