import type {
  AuthzenConfiguration,
  AuthzenEvaluation,
  AuthzenEvaluationRequest,
  AuthzenEvaluations,
  AuthzenEvaluationsRequest,
} from './authzen.types.js';

export abstract class AuthzenPort {
  abstract getConfiguration(): Promise<AuthzenConfiguration>;
  abstract evaluate(accessToken: string, request: AuthzenEvaluationRequest): Promise<AuthzenEvaluation>;
  abstract evaluateMany(accessToken: string, request: AuthzenEvaluationsRequest): Promise<AuthzenEvaluations>;
}
