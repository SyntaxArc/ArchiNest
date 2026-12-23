import type { SearchAttributes, Workflow } from '@temporalio/common';
import type { ScheduleOverlapPolicy, ScheduleSpec, WorkflowIdConflictPolicy, WorkflowIdReusePolicy } from '@temporalio/client';

export type WorkflowType = string | Workflow;

export interface ExecuteWorkflowOptions {
  workflowId?: string;
  taskQueue?: string;
  executionTimeout?: number;
  runTimeout?: number;
  taskTimeout?: number;
  idReusePolicy?: WorkflowIdReusePolicy;
  idConflictPolicy?: WorkflowIdConflictPolicy;
}

export interface StartWorkflowOptions extends ExecuteWorkflowOptions {
  memo?: Record<string, unknown>;
  searchAttributes?: SearchAttributes;
}

export interface ListWorkflowsOptions {
  query?: string;
  pageSize?: number;
  limit?: number;
}

export interface SchedulePolicies {
  overlap?: ScheduleOverlapPolicy;
  catchupWindow?: number;
  pauseOnFailure?: boolean;
}

export interface CreateScheduleOptions {
  workflowId?: string;
  schedulePolicy?: SchedulePolicies;
  args?: unknown[];
  memo?: Record<string, unknown>;
}

export interface UpdateScheduleOptions {
  spec?: ScheduleSpec;
  schedulePolicy?: SchedulePolicies;
}
