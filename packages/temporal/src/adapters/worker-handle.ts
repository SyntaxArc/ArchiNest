import { Logger } from '@nestjs/common';
import type { Workflow } from '@temporalio/common';
import type { Worker } from '@temporalio/worker';
import { WorkerShutdownError } from '@archinest/core';
import { errorTypeOf } from '../internal/error-mapping.js';
import type { WorkerHandle, WorkerStats } from '../ports/worker.port.js';

export const SHUTDOWN_MARGIN_SECONDS = 10;

export interface WorkerHandleSettings {
  workerId: string;
  taskQueue: string;
  identity: string;
  buildId: string | undefined;
  workflows: readonly Workflow[];
  activities: readonly string[];
  maxConcurrentWorkflowTasks: number | undefined;
  maxConcurrentActivities: number | undefined;
  gracefulShutdownSeconds: number;
}

export class TemporalWorkerHandle implements WorkerHandle {
  private readonly logger = new Logger('TemporalWorker');
  private running = false;
  private failure: unknown;
  private finished: Promise<void> = Promise.resolve();

  constructor(
    readonly worker: Pick<Worker, 'run' | 'shutdown'>,
    private readonly settings: WorkerHandleSettings,
  ) {}

  get workerId(): string {
    return this.settings.workerId;
  }

  get taskQueue(): string {
    return this.settings.taskQueue;
  }

  get identity(): string {
    return this.settings.identity;
  }

  get buildId(): string | undefined {
    return this.settings.buildId;
  }

  get workflows(): readonly Workflow[] {
    return this.settings.workflows;
  }

  get activities(): readonly string[] {
    return this.settings.activities;
  }

  get isRunning(): boolean {
    return this.running;
  }

  get runError(): unknown {
    return this.failure;
  }

  start(): void {
    this.running = true;
    this.finished = this.worker.run().then(
      () => {
        this.running = false;
      },
      (error: unknown) => {
        this.running = false;
        this.failure = error;
        this.logger.error(`Worker on task queue "${this.taskQueue}" stopped unexpectedly: ${errorTypeOf(error)}`);
      },
    );
  }

  async stop(gracePeriod: number = this.settings.gracefulShutdownSeconds): Promise<void> {
    if (!this.running) return;
    const context = { taskQueue: this.taskQueue, workerId: this.workerId, workerIdentity: this.identity };
    let timer: NodeJS.Timeout | undefined;
    try {
      this.worker.shutdown();
      const timedOut = new Promise<boolean>((resolve) => {
        timer = setTimeout(resolve, (gracePeriod + SHUTDOWN_MARGIN_SECONDS) * 1000, true);
      });
      if (await Promise.race([this.finished.then(() => false), timedOut])) {
        throw new WorkerShutdownError({ ...context, gracePeriod, reason: 'timeout' });
      }
    } catch (error) {
      if (error instanceof WorkerShutdownError) throw error;
      throw new WorkerShutdownError({ ...context, errorType: errorTypeOf(error) }, { cause: error });
    } finally {
      clearTimeout(timer);
    }
  }

  async waitUntilStopped(): Promise<void> {
    await this.finished;
    if (this.failure !== undefined) throw this.failure;
  }

  getStats(): WorkerStats {
    return {
      workerId: this.workerId,
      taskQueue: this.taskQueue,
      identity: this.identity,
      buildId: this.buildId,
      isRunning: this.isRunning,
      workflowCount: this.workflows.length,
      activityCount: this.activities.length,
      maxConcurrentWorkflowTasks: this.settings.maxConcurrentWorkflowTasks,
      maxConcurrentActivities: this.settings.maxConcurrentActivities,
    };
  }
}
