import type { SearchAttributes, Workflow } from '@temporalio/common';
import type { WorkflowClass } from '../workflow/decorators.js';
import type { ScheduleOverlapPolicy, ScheduleSpec, WorkflowExecutionInfo, WorkflowIdConflictPolicy, WorkflowIdReusePolicy } from '@temporalio/client';

export type WorkflowType = string | Workflow | WorkflowClass;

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
  nextPageToken?: Uint8Array;
}

export interface WorkflowListing extends AsyncIterable<WorkflowExecutionInfo> {
  readonly nextPageToken: Uint8Array | undefined;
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
