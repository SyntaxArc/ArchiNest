import { KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import { adminCreate, adminGet, adminList } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { segment } from '../../internal/payload.js';
import { AuthenticationFlowsPort } from './authentication-flows.port.js';
import type {
  AuthenticationExecution,
  AuthenticationExecutionInfo,
  AuthenticationFlow,
  SubflowInput,
} from './authentication-flows.types.js';

const FLOWS = '/authentication/flows';
const EXECUTIONS = '/authentication/executions';

export class AuthenticationFlowsAdapter extends AuthenticationFlowsPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  create(flow: AuthenticationFlow, skipExists = false): Promise<string> {
    return this.created(FLOWS, flow, skipExists, async () => (await this.list()).find((item) => item.alias === flow.alias)?.id);
  }

  copy(flowAlias: string, newName: string): Promise<string> {
    return adminCreate(this.connection, `${FLOWS}/${segment(flowAlias)}/copy`, { newName });
  }

  list(): Promise<AuthenticationFlow[]> {
    return adminList(this.connection, FLOWS);
  }

  get(flowId: string): Promise<AuthenticationFlow> {
    return adminGet(this.connection, `${FLOWS}/${segment(flowId)}`);
  }

  async update(flowId: string, flow: AuthenticationFlow): Promise<void> {
    await this.connection.admin('PUT', `${FLOWS}/${segment(flowId)}`, { json: flow });
  }

  async delete(flowId: string): Promise<void> {
    await this.connection.admin('DELETE', `${FLOWS}/${segment(flowId)}`);
  }

  listExecutions(flowAlias: string): Promise<AuthenticationExecutionInfo[]> {
    return adminList(this.connection, this.executions(flowAlias));
  }

  getExecution(executionId: string): Promise<AuthenticationExecution> {
    return adminGet(this.connection, `${EXECUTIONS}/${segment(executionId)}`);
  }

  addExecution(flowAlias: string, provider: string): Promise<string> {
    return adminCreate(this.connection, `${this.executions(flowAlias)}/execution`, { provider });
  }

  addSubflow(flowAlias: string, subflow: SubflowInput, skipExists = false): Promise<string> {
    return this.created(`${this.executions(flowAlias)}/flow`, subflow, skipExists, async () => {
      const executions = await this.listExecutions(flowAlias);
      return executions.find((item) => item.displayName === subflow.alias)?.flowId;
    });
  }

  createExecution(execution: AuthenticationExecution): Promise<string> {
    return adminCreate(this.connection, EXECUTIONS, execution);
  }

  async updateExecutions(flowAlias: string, execution: AuthenticationExecutionInfo): Promise<void> {
    await this.connection.admin('PUT', this.executions(flowAlias), { json: execution });
  }

  async deleteExecution(executionId: string): Promise<void> {
    await this.connection.admin('DELETE', `${EXECUTIONS}/${segment(executionId)}`);
  }

  async changeExecutionPriority(executionId: string, diff: number): Promise<void> {
    const direction = diff > 0 ? 'raise-priority' : 'lower-priority';
    for (let step = 0; step < Math.abs(diff); step += 1) {
      await this.connection.admin('POST', `${EXECUTIONS}/${segment(executionId)}/${direction}`);
    }
  }

  private executions(flowAlias: string): string {
    return `${FLOWS}/${segment(flowAlias)}/executions`;
  }

  private async created(path: string, json: unknown, skipExists: boolean, find: () => Promise<string | undefined>): Promise<string> {
    try {
      return await adminCreate(this.connection, path, json);
    } catch (error) {
      if (!skipExists || !(error instanceof KeycloakResourceExistsError)) throw error;
      const id = await find();
      if (id === undefined) throw new KeycloakResourceNotFoundError({ path }, { cause: error });
      return id;
    }
  }
}
