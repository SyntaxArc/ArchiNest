import { randomUUID } from 'node:crypto';
import type { AuthenticationExecution, AuthenticationFlow } from '../../resources/authentication-flows/authentication-flows.types.js';
import type { AuthenticatorConfig } from '../../resources/authenticators/authenticators.types.js';

export class AuthenticationState {
  readonly flows = new Map<string, AuthenticationFlow>();
  readonly executions = new Map<string, AuthenticationExecution>();
  readonly configs = new Map<string, AuthenticatorConfig>();

  constructor() {
    this.clear();
  }

  clear(): void {
    this.flows.clear();
    this.executions.clear();
    this.configs.clear();
    const flowId: string = randomUUID();
    this.flows.set(flowId, { id: flowId, alias: 'browser', providerId: 'basic-flow', topLevel: true, builtIn: true });
    const configId: string = randomUUID();
    this.configs.set(configId, { id: configId, alias: 'browser-config', config: {} });
    const executionId: string = randomUUID();
    this.executions.set(executionId, {
      id: executionId,
      authenticator: 'identity-provider-redirector',
      authenticatorConfig: configId,
      parentFlow: flowId,
      requirement: 'ALTERNATIVE',
      priority: 0,
    });
  }

  childrenOf(flowId: string): AuthenticationExecution[] {
    return [...this.executions.values()]
      .filter((execution) => execution.parentFlow === flowId)
      .sort((left, right) => (left.priority ?? 0) - (right.priority ?? 0));
  }
}
