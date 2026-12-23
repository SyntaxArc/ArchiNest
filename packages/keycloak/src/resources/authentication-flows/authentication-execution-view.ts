import type { AuthenticationState } from '../../mocks/stores/authentication-state.js';
import type { AuthenticationExecutionInfo } from './authentication-flows.types.js';

export function executionInfo(state: AuthenticationState, flowId: string, level = 0): AuthenticationExecutionInfo[] {
  return state.childrenOf(flowId).flatMap((execution, index) => {
    const subflow = execution.flowId === undefined ? undefined : state.flows.get(execution.flowId);
    const own: AuthenticationExecutionInfo = {
      level,
      index,
      ...(execution.id === undefined ? {} : { id: execution.id }),
      ...(execution.requirement === undefined ? {} : { requirement: execution.requirement }),
      ...(execution.priority === undefined ? {} : { priority: execution.priority }),
      ...(execution.authenticator === undefined
        ? {}
        : { providerId: execution.authenticator, displayName: execution.authenticator }),
      ...(execution.authenticatorConfig === undefined ? {} : { authenticationConfig: execution.authenticatorConfig }),
      ...(subflow?.alias === undefined ? {} : { authenticationFlow: true, displayName: subflow.alias, flowId: subflow.id ?? '' }),
    };
    return subflow?.id === undefined ? [own] : [own, ...executionInfo(state, subflow.id, level + 1)];
  });
}
