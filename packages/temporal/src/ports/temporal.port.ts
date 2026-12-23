import type { ScheduleSpec, WorkflowExecutionDescription, WorkflowExecutionInfo, WorkflowHandle } from '@temporalio/client';
import type { CreateScheduleOptions, ExecuteWorkflowOptions, ListWorkflowsOptions, StartWorkflowOptions, WorkflowType } from './temporal.types.js';

export abstract class TemporalPort {
  abstract startWorkflow(workflow: WorkflowType, arg?: unknown, options?: StartWorkflowOptions): Promise<WorkflowHandle>;

  abstract executeWorkflow<T = unknown>(workflow: WorkflowType, arg?: unknown, options?: ExecuteWorkflowOptions): Promise<T>;

  abstract getWorkflowHandle(workflowId: string, runId?: string): Promise<WorkflowHandle>;

  abstract cancelWorkflow(workflowId: string, runId?: string, reason?: string): Promise<void>;

  abstract terminateWorkflow(workflowId: string, runId?: string, reason?: string): Promise<void>;

  abstract signalWorkflow(workflowId: string, signalName: string, arg?: unknown, runId?: string): Promise<void>;

  abstract queryWorkflow<T = unknown>(workflowId: string, queryName: string, arg?: unknown, runId?: string): Promise<T>;

  abstract listWorkflows(options?: ListWorkflowsOptions): Promise<WorkflowExecutionInfo[]>;

  abstract describeWorkflow(workflowId: string, runId?: string): Promise<WorkflowExecutionDescription>;

  abstract createSchedule(
    scheduleId: string,
    workflow: WorkflowType,
    spec: ScheduleSpec,
    taskQueue: string,
    options?: CreateScheduleOptions,
  ): Promise<void>;

  abstract deleteSchedule(scheduleId: string): Promise<void>;

  abstract close(): Promise<void>;
}
