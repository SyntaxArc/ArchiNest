export interface AuthenticationFlow {
  id?: string;
  alias?: string;
  description?: string;
  providerId?: string;
  topLevel?: boolean;
  builtIn?: boolean;
  authenticationExecutions?: Record<string, unknown>[];
}

export interface AuthenticationExecution {
  id?: string;
  authenticator?: string;
  authenticatorConfig?: string;
  authenticatorFlow?: boolean;
  requirement?: string;
  priority?: number;
  flowId?: string;
  parentFlow?: string;
}

export interface AuthenticationExecutionInfo {
  id?: string;
  requirement?: string;
  displayName?: string;
  alias?: string;
  description?: string;
  requirementChoices?: string[];
  configurable?: boolean;
  authenticationFlow?: boolean;
  providerId?: string;
  authenticationConfig?: string;
  flowId?: string;
  level?: number;
  index?: number;
  priority?: number;
}

export interface SubflowInput {
  alias: string;
  type?: string;
  provider?: string;
  description?: string;
}
