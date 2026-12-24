import {
  executeChild,
  log,
  proxyActivities,
  workflowInfo,
  type ActivityOptions,
} from '@temporalio/workflow';
import type { WorkflowClass } from './decorators.js';

export { Workflow, WorkflowQuery, WorkflowRun, WorkflowSignal, WorkflowUpdate } from './decorators.js';
export type { MemberDecorator, WorkflowClass, WorkflowDecoratorOptions } from './decorators.js';

export interface WorkflowDefaults {
  startToCloseTimeout: number;
  heartbeatTimeout?: number;
  executionTimeout?: number;
  retry: {
    initialInterval: number;
    maximumAttempts: number;
    backoffCoefficient: number;
    maximumInterval: number;
    nonRetryableErrorTypes?: string[];
  };
}

declare const ARCHINEST_TEMPORAL_DEFAULTS: WorkflowDefaults | undefined;

export function workflowDefaults(): WorkflowDefaults {
  if (typeof ARCHINEST_TEMPORAL_DEFAULTS !== 'undefined') return ARCHINEST_TEMPORAL_DEFAULTS;
  return {
    startToCloseTimeout: 30,
    retry: { initialInterval: 1, maximumAttempts: 3, backoffCoefficient: 2, maximumInterval: 60 },
  };
}

export interface ActivityCallOptions {
  startToCloseTimeout?: number;
  heartbeatTimeout?: number;
  retry?: ActivityOptions['retry'];
  taskQueue?: string;
}

export interface ChildWorkflowCallOptions {
  workflowId?: string;
  taskQueue?: string;
  executionTimeout?: number;
}

export abstract class BaseWorkflow<T, R> {
  abstract run(input: T): Promise<R>;

  protected executeActivityWithRetry<Result = unknown>(activity: string, arg: unknown, options: ActivityCallOptions = {}): Promise<Result> {
    const defaults = workflowDefaults();
    const heartbeat = options.heartbeatTimeout ?? defaults.heartbeatTimeout;
    const activities = proxyActivities<Record<string, (input: unknown) => Promise<Result>>>({
      startToCloseTimeout: (options.startToCloseTimeout ?? defaults.startToCloseTimeout) * 1000,
      ...(heartbeat === undefined ? {} : { heartbeatTimeout: heartbeat * 1000 }),
      retry: options.retry ?? {
        ...defaults.retry,
        initialInterval: defaults.retry.initialInterval * 1000,
        maximumInterval: defaults.retry.maximumInterval * 1000,
      },
      ...(options.taskQueue === undefined ? {} : { taskQueue: options.taskQueue }),
    });
    const call = activities[activity] as (input: unknown) => Promise<Result>;
    return call(arg);
  }

  protected executeChildWorkflow<Result = unknown>(
    workflow: string | WorkflowClass,
    arg: unknown,
    options: ChildWorkflowCallOptions = {},
  ): Promise<Result> {
    const timeout = options.executionTimeout ?? workflowDefaults().executionTimeout;
    const childOptions = {
      args: [arg],
      ...(options.workflowId === undefined ? {} : { workflowId: options.workflowId }),
      ...(options.taskQueue === undefined ? {} : { taskQueue: options.taskQueue }),
      ...(timeout === undefined ? {} : { workflowExecutionTimeout: timeout * 1000 }),
    };
    return executeChild(typeof workflow === 'string' ? workflow : workflow.name, childOptions) as Promise<Result>;
  }

  protected logWorkflowEvent(event: string, details: Record<string, unknown> = {}): void {
    const { workflowId, workflowType } = workflowInfo();
    log.info('Workflow event', { workflowId, workflowType, event, ...details });
  }
}
