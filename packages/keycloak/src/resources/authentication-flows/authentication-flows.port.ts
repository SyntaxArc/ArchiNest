import type {
  AuthenticationExecution,
  AuthenticationExecutionInfo,
  AuthenticationFlow,
  SubflowInput,
} from './authentication-flows.types.js';

export abstract class AuthenticationFlowsPort {
  abstract create(flow: AuthenticationFlow, skipExists?: boolean): Promise<string>;
  abstract copy(flowAlias: string, newName: string): Promise<string>;
  abstract list(): Promise<AuthenticationFlow[]>;
  abstract get(flowId: string): Promise<AuthenticationFlow>;
  abstract update(flowId: string, flow: AuthenticationFlow): Promise<void>;
  abstract delete(flowId: string): Promise<void>;
  abstract listExecutions(flowAlias: string): Promise<AuthenticationExecutionInfo[]>;
  abstract getExecution(executionId: string): Promise<AuthenticationExecution>;
  abstract addExecution(flowAlias: string, provider: string): Promise<string>;
  abstract addSubflow(flowAlias: string, subflow: SubflowInput, skipExists?: boolean): Promise<string>;
  abstract createExecution(execution: AuthenticationExecution): Promise<string>;
  abstract updateExecutions(flowAlias: string, execution: AuthenticationExecutionInfo): Promise<void>;
  abstract deleteExecution(executionId: string): Promise<void>;
  abstract changeExecutionPriority(executionId: string, diff: number): Promise<void>;
}
