import type { Workflow } from '@temporalio/common';
import type { WorkerDeploymentOptions, WorkerOptions, WorkflowBundleOption } from '@temporalio/worker';

export type ActivityFunction = (...args: never[]) => unknown;

export interface NamedActivity {
  readonly activityName: string;
  asActivity(): ActivityFunction;
}

export type ActivityRegistration = (ActivityFunction | NamedActivity)[] | Record<string, ActivityFunction>;

export interface StartWorkerOptions {
  workflowsPath?: string;
  workflowBundle?: WorkflowBundleOption;
  activities?: ActivityRegistration;
  identity?: string;
  maxConcurrentWorkflowTasks?: number;
  maxConcurrentActivities?: number;
  tuner?: WorkerOptions['tuner'];
  deploymentOptions?: WorkerDeploymentOptions;
  workflowFailureErrorTypes?: WorkerOptions['workflowFailureErrorTypes'];
}

export interface WorkerStats {
  workerId: string;
  taskQueue: string;
  identity: string;
  buildId: string | undefined;
  isRunning: boolean;
  workflowCount: number;
  activityCount: number;
  maxConcurrentWorkflowTasks: number | undefined;
  maxConcurrentActivities: number | undefined;
}

export abstract class WorkerHandle {
  abstract readonly workerId: string;
  abstract readonly taskQueue: string;
  abstract readonly identity: string;
  abstract readonly buildId: string | undefined;
  abstract readonly workflows: readonly Workflow[];
  abstract readonly activities: readonly string[];
  abstract readonly isRunning: boolean;
  abstract readonly runError: unknown;

  abstract stop(gracePeriod?: number): Promise<void>;

  abstract waitUntilStopped(): Promise<void>;

  abstract getStats(): WorkerStats;
}

export abstract class WorkerPort {
  abstract startWorker(taskQueue: string, options?: StartWorkerOptions): Promise<WorkerHandle>;

  abstract stopWorker(handle: WorkerHandle): Promise<void>;

  abstract shutdownAllWorkers(): Promise<void>;
}
