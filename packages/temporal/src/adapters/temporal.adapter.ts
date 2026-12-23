import { randomUUID } from 'node:crypto';
import { Client } from '@temporalio/client';
import type { ConnectionOptions, WorkflowExecutionDescription, WorkflowExecutionInfo, WorkflowHandle, WorkflowStartOptions } from '@temporalio/client';
import type { RetryPolicy, Workflow } from '@temporalio/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { AlreadyExistsError, TemporalConfigSection } from '@archinest/core';
import { connectionOptions } from '../internal/connection-options.js';
import { mapped } from '../internal/error-mapping.js';
import { uuid7 } from '../internal/uuid.js';
import type { TemporalPort } from '../ports/temporal.port.js';
import type { ExecuteWorkflowOptions, ListWorkflowsOptions, StartWorkflowOptions, WorkflowType } from '../ports/temporal.types.js';
import { TemporalConnection, type TemporalAdapterOptions } from './temporal-connection.js';
import { TemporalScheduleOperations } from './temporal-schedules.js';

const duration = (override: number | undefined, fallback: number | undefined): number | undefined => {
  const seconds = override ?? fallback;
  return seconds === undefined || seconds === 0 ? undefined : seconds * 1000;
};

export class TemporalAdapter extends TemporalScheduleOperations implements TemporalPort, OnModuleDestroy {
  private readonly connection: TemporalConnection;

  constructor(
    readonly config: TemporalConfigSection = new TemporalConfigSection(),
    options: TemporalAdapterOptions = {},
  ) {
    super();
    this.connection = new TemporalConnection(config, options, (clientOptions) => new Client(clientOptions));
  }

  getClient(): Promise<Client> {
    return this.connection.client();
  }

  async startWorkflow(workflow: WorkflowType, arg?: unknown, options: StartWorkflowOptions = {}): Promise<WorkflowHandle> {
    const workflowId = options.workflowId ?? uuid7();
    try {
      return await mapped('startWorkflow', workflowId, async () => {
        const client = await this.getClient();
        return client.workflow.start<Workflow>(workflow, this.startOptions(workflowId, arg, options));
      });
    } catch (error) {
      throw await this.withRunIds(error, workflowId);
    }
  }

  async executeWorkflow<T = unknown>(workflow: WorkflowType, arg?: unknown, options: ExecuteWorkflowOptions = {}): Promise<T> {
    const handle = await this.startWorkflow(workflow, arg, options);
    return (await handle.result()) as T;
  }

  getWorkflowHandle(workflowId: string, runId?: string): Promise<WorkflowHandle> {
    return mapped('getWorkflowHandle', workflowId, async () => (await this.getClient()).workflow.getHandle(workflowId, runId));
  }

  cancelWorkflow(workflowId: string, runId?: string, reason?: string): Promise<void> {
    return mapped('cancelWorkflow', workflowId, async () => {
      const client = await this.getClient();
      if (reason === undefined || reason === '') {
        await client.workflow.getHandle(workflowId, runId).cancel();
        return;
      }
      await client.workflowService.requestCancelWorkflowExecution({
        namespace: this.config.NAMESPACE,
        workflowExecution: { workflowId, runId: runId ?? null },
        identity: client.workflow.options.identity,
        requestId: randomUUID(),
        reason,
      });
    });
  }

  terminateWorkflow(workflowId: string, runId?: string, reason?: string): Promise<void> {
    return mapped('terminateWorkflow', workflowId, async () => {
      await (await this.getWorkflowHandle(workflowId, runId)).terminate(reason);
    });
  }

  signalWorkflow(workflowId: string, signalName: string, arg?: unknown, runId?: string): Promise<void> {
    return mapped('signalWorkflow', workflowId, async () => {
      const handle = await this.getWorkflowHandle(workflowId, runId);
      await handle.signal(signalName, ...((arg === undefined ? [] : [arg]) as []));
    });
  }

  queryWorkflow<T = unknown>(workflowId: string, queryName: string, arg?: unknown, runId?: string): Promise<T> {
    return mapped('queryWorkflow', workflowId, async () => {
      const handle = await this.getWorkflowHandle(workflowId, runId);
      return handle.query<T, unknown[]>(queryName, ...(arg === undefined ? [] : [arg]));
    });
  }

  listWorkflows(options: ListWorkflowsOptions = {}): Promise<WorkflowExecutionInfo[]> {
    return mapped('listWorkflows', undefined, async () => {
      const found: WorkflowExecutionInfo[] = [];
      for await (const execution of await this.iterWorkflows(options)) found.push(execution);
      return found;
    });
  }

  async iterWorkflows(options: ListWorkflowsOptions = {}): Promise<AsyncIterable<WorkflowExecutionInfo>> {
    const client = await this.getClient();
    const { query, pageSize = 100, limit } = options;
    const source = client.workflow.list({ pageSize, ...(query === undefined ? {} : { query }) });
    return (async function* () {
      let count = 0;
      if (limit === 0) return;
      try {
        for await (const execution of source) {
          yield execution;
          count += 1;
          if (count === limit) return;
        }
      } catch (error) {
        throw await mapped('iterWorkflows', undefined, () => Promise.reject(error as Error)).catch((mappedError: unknown) => mappedError);
      }
    })();
  }

  describeWorkflow(workflowId: string, runId?: string): Promise<WorkflowExecutionDescription> {
    return mapped('describeWorkflow', workflowId, async () => (await this.getWorkflowHandle(workflowId, runId)).describe());
  }

  connectionOptions(): ConnectionOptions {
    return connectionOptions(this.config);
  }

  close(): Promise<void> {
    return this.connection.close();
  }

  onModuleDestroy(): Promise<void> {
    return this.close();
  }

  workflowRetryPolicy(): RetryPolicy | undefined {
    if (!this.config.WORKFLOW.RETRY_ENABLED) return undefined;
    const retry = this.config.RETRY;
    return {
      initialInterval: retry.INITIAL_INTERVAL * 1000,
      maximumAttempts: retry.MAXIMUM_ATTEMPTS,
      backoffCoefficient: retry.BACKOFF_COEFFICIENT,
      maximumInterval: retry.MAXIMUM_INTERVAL * 1000,
      nonRetryableErrorTypes: retry.NON_RETRYABLE_ERROR_TYPES,
    };
  }

  startOptions(workflowId: string, arg: unknown, options: StartWorkflowOptions): WorkflowStartOptions {
    const { WORKFLOW } = this.config;
    const values = {
      workflowExecutionTimeout: duration(options.executionTimeout, WORKFLOW.EXECUTION_TIMEOUT),
      workflowRunTimeout: duration(options.runTimeout, WORKFLOW.RUN_TIMEOUT),
      workflowTaskTimeout: duration(options.taskTimeout, WORKFLOW.TASK_TIMEOUT),
      retry: this.workflowRetryPolicy(),
      memo: options.memo,
      searchAttributes: options.searchAttributes,
      workflowIdReusePolicy: options.idReusePolicy,
      workflowIdConflictPolicy: options.idConflictPolicy,
    };
    const configured = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
    return {
      ...configured,
      workflowId,
      taskQueue: options.taskQueue ?? this.config.TASK_QUEUE,
      args: arg === undefined ? [] : [arg],
    } as WorkflowStartOptions;
  }

  private async withRunIds(error: unknown, workflowId: string): Promise<unknown> {
    if (!(error instanceof AlreadyExistsError)) return error;
    const description = await this.describeWorkflow(workflowId).catch(() => undefined);
    const firstRunId = description?.raw.workflowExecutionInfo?.firstRunId ?? undefined;
    return new AlreadyExistsError(
      { ...error.details, run_id: error.details?.['run_id'] ?? description?.runId, first_run_id: firstRunId },
      { cause: error.cause },
    );
  }
}
