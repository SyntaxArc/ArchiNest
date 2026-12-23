export interface AuthzenSubject {
  type: 'user' | 'client';
  id: string;
  properties?: Record<string, unknown>;
}

export interface AuthzenResource {
  type: string;
  id: string;
  properties?: Record<string, unknown>;
}

export interface AuthzenAction {
  name: string;
}

export interface AuthzenEvaluationRequest {
  subject: AuthzenSubject;
  resource: AuthzenResource;
  action: AuthzenAction;
  context?: Record<string, unknown>;
}

export interface AuthzenEvaluation {
  decision: boolean;
  context?: Record<string, unknown>;
}

export interface AuthzenEvaluationsRequest {
  subject?: AuthzenSubject;
  resource?: AuthzenResource;
  action?: AuthzenAction;
  context?: Record<string, unknown>;
  evaluations: Partial<AuthzenEvaluationRequest>[];
  options?: { evaluations_semantic?: 'execute_all' | 'deny_on_first_deny' | 'permit_on_first_permit' };
}

export interface AuthzenEvaluations {
  evaluations: AuthzenEvaluation[];
}

export interface AuthzenConfiguration {
  policy_decision_point?: string;
  access_evaluation_endpoint?: string;
  access_evaluations_endpoint?: string;
}
