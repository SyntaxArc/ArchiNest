import { randomUUID } from 'node:crypto';
import { KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import { executionInfo } from './authentication-execution-view.js';
import { AuthenticationFlowsPort } from './authentication-flows.port.js';
import type {
  AuthenticationExecution,
  AuthenticationExecutionInfo,
  AuthenticationFlow,
  SubflowInput,
} from './authentication-flows.types.js';

export class AuthenticationFlowsMock extends AuthenticationFlowsPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async create(flow: AuthenticationFlow, skipExists = false): Promise<string> {
    const existing = this.byAlias(flow.alias);
    if (existing?.id !== undefined) {
      if (skipExists) return existing.id;
      throw new KeycloakResourceExistsError({ alias: flow.alias });
    }
    const id: string = randomUUID();
    this.store.authentication.flows.set(id, { builtIn: false, ...structuredClone(flow), id });
    return id;
  }

  async copy(flowAlias: string, newName: string): Promise<string> {
    const source = this.requireAlias(flowAlias);
    const id = await this.create({ ...source, alias: newName, builtIn: false });
    for (const execution of this.store.authentication.childrenOf(source.id ?? '')) {
      const copyId: string = randomUUID();
      this.store.authentication.executions.set(copyId, { ...execution, id: copyId, parentFlow: id });
    }
    return id;
  }

  async list(): Promise<AuthenticationFlow[]> {
    return structuredClone([...this.store.authentication.flows.values()].filter((flow) => flow.topLevel !== false));
  }

  async get(flowId: string): Promise<AuthenticationFlow> {
    return structuredClone(this.requireFlow(flowId));
  }

  async update(flowId: string, flow: AuthenticationFlow): Promise<void> {
    const current = this.requireFlow(flowId);
    this.store.authentication.flows.set(flowId, { ...current, ...structuredClone(flow), id: flowId });
  }

  async delete(flowId: string): Promise<void> {
    this.requireFlow(flowId);
    for (const execution of this.store.authentication.childrenOf(flowId)) await this.deleteExecution(execution.id ?? '');
    this.store.authentication.flows.delete(flowId);
  }

  async listExecutions(flowAlias: string): Promise<AuthenticationExecutionInfo[]> {
    return executionInfo(this.store.authentication, this.requireAlias(flowAlias).id ?? '');
  }

  async getExecution(executionId: string): Promise<AuthenticationExecution> {
    return { ...this.requireExecution(executionId) };
  }

  async addExecution(flowAlias: string, provider: string): Promise<string> {
    return this.createExecution({ authenticator: provider, parentFlow: this.requireAlias(flowAlias).id ?? '' });
  }

  async addSubflow(flowAlias: string, subflow: SubflowInput, skipExists = false): Promise<string> {
    const parentFlow = this.requireAlias(flowAlias).id ?? '';
    const known = this.byAlias(subflow.alias)?.id;
    if (skipExists && known !== undefined) return known;
    const flowId = await this.create({
      alias: subflow.alias,
      providerId: subflow.type ?? 'basic-flow',
      topLevel: false,
      ...(subflow.description === undefined ? {} : { description: subflow.description }),
    });
    await this.createExecution({ authenticatorFlow: true, flowId, parentFlow });
    return flowId;
  }

  async createExecution(execution: AuthenticationExecution): Promise<string> {
    const siblings = this.store.authentication.childrenOf(this.requireFlow(execution.parentFlow ?? '').id ?? '');
    const id: string = randomUUID();
    this.store.authentication.executions.set(id, {
      requirement: 'DISABLED',
      priority: (siblings.at(-1)?.priority ?? -1) + 1,
      ...execution,
      id,
    });
    return id;
  }

  async updateExecutions(flowAlias: string, execution: AuthenticationExecutionInfo): Promise<void> {
    this.requireAlias(flowAlias);
    const current = this.requireExecution(execution.id ?? '');
    if (execution.requirement !== undefined) current.requirement = execution.requirement;
    if (execution.priority !== undefined) current.priority = execution.priority;
  }

  async deleteExecution(executionId: string): Promise<void> {
    this.requireExecution(executionId);
    this.store.authentication.executions.delete(executionId);
  }

  async changeExecutionPriority(executionId: string, diff: number): Promise<void> {
    const execution = this.requireExecution(executionId);
    const siblings = this.store.authentication.childrenOf(execution.parentFlow ?? '');
    const from = siblings.indexOf(execution);
    const to = Math.min(Math.max(from - diff, 0), siblings.length - 1);
    siblings.splice(to, 0, ...siblings.splice(from, 1));
    siblings.forEach((sibling, priority) => (sibling.priority = priority));
  }

  private byAlias(alias: string | undefined): AuthenticationFlow | undefined {
    return [...this.store.authentication.flows.values()].find((flow) => flow.alias === alias);
  }

  private requireAlias(alias: string): AuthenticationFlow {
    const flow = this.byAlias(alias);
    if (flow === undefined) throw new KeycloakResourceNotFoundError({ alias });
    return flow;
  }

  private requireFlow(flowId: string): AuthenticationFlow {
    const flow = this.store.authentication.flows.get(flowId);
    if (flow === undefined) throw new KeycloakResourceNotFoundError({ flowId });
    return flow;
  }

  private requireExecution(executionId: string): AuthenticationExecution {
    const execution = this.store.authentication.executions.get(executionId);
    if (execution === undefined) throw new KeycloakResourceNotFoundError({ executionId });
    return execution;
  }
}
