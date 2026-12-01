export interface RequiredActionProvider {
  alias: string;
  name?: string;
  providerId?: string;
  enabled?: boolean;
  defaultAction?: boolean;
  priority?: number;
  [key: string]: unknown;
}

export interface ExecuteActionsEmailOptions {
  clientId?: string;
  redirectUri?: string;
  lifespanSeconds?: number;
}

export interface SendVerifyEmailOptions {
  clientId?: string;
  redirectUri?: string;
}

export interface UpdateRequiredActionProviderInput {
  enabled?: boolean;
  defaultAction?: boolean;
  priority?: number;
}
