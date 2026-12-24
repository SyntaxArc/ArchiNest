import type { OnModuleDestroy } from '@nestjs/common';
import { NativeConnection, Worker, type WorkerOptions } from '@temporalio/worker';
import { BaseConfig, WorkerConnectionError, WorkerShutdownError } from '@archinest/core';
import type { TemporalConfigSection } from '@archinest/core';
import { errorTypeOf } from '../internal/error-mapping.js';
import { uuid7 } from '../internal/uuid.js';
import {
  activityMap,
  assertBundledDefaults,
  nativeConnectionOptions,
  workerTuning,
  workflowBundlerOptions,
  workflowsIn,
} from '../internal/worker-options.js';
import { WorkerPort, type ActivityFunction, type StartWorkerOptions, type WorkerHandle, type WorkerStats } from '../ports/worker.port.js';
import { installMetricsRuntime } from '../runtime/metrics-runtime.js';
import { tracingEnabled, workerTracingOptions } from '../tracing/temporal-tracing.js';
import type { TemporalAdapterOptions } from './temporal-connection.js';
import { TemporalWorkerHandle } from './worker-handle.js';

export class TemporalWorkerManager extends WorkerPort implements OnModuleDestroy {
  private readonly workers = new Map<string, WorkerHandle>();
  private connecting: Promise<NativeConnection> | undefined;

  constructor(
    readonly config: TemporalConfigSection = BaseConfig.globalConfig().TEMPORAL,
    private readonly options: TemporalAdapterOptions = {},
    private readonly discovered: () => Record<string, ActivityFunction> = () => ({}),
  ) {
    super();
  }

  get workerCount(): number {
    return this.workers.size;
  }

  async startWorker(taskQueue: string, options: StartWorkerOptions = {}): Promise<WorkerHandle> {
    if (taskQueue.trim() === '') throw new WorkerConnectionError({ taskQueue, reason: 'Task queue name cannot be empty' });
    await assertBundledDefaults(options.workflowBundle);
    const workerId = uuid7();
    const identity = options.identity ?? `worker-${workerId.slice(-12)}`;
    try {
      installMetricsRuntime(this.config, this.options.otel);
      const workerOptions = await this.workerOptions(taskQueue, identity, options);
      const handle = new TemporalWorkerHandle(await Worker.create(workerOptions), {
        workerId,
        taskQueue,
        identity,
        buildId: options.deploymentOptions?.version.buildId,
        workflows: await workflowsIn(options.workflowsPath),
        activities: Object.keys(workerOptions.activities ?? {}),
        maxConcurrentWorkflowTasks: options.maxConcurrentWorkflowTasks,
        maxConcurrentActivities: options.maxConcurrentActivities,
        gracefulShutdownSeconds: this.config.WORKER.GRACEFUL_SHUTDOWN_SECONDS,
      });
      handle.start();
      this.workers.set(workerId, handle);
      return handle;
    } catch (error) {
      throw new WorkerConnectionError({ taskQueue, workerId, identity, errorType: errorTypeOf(error) }, { cause: error });
    }
  }

  async stopWorker(handle: WorkerHandle): Promise<void> {
    if (!this.workers.has(handle.workerId)) return;
    try {
      await handle.stop();
    } catch (error) {
      if (!handle.isRunning) this.workers.delete(handle.workerId);
      throw error;
    }
    this.workers.delete(handle.workerId);
  }

  async shutdownAllWorkers(): Promise<void> {
    const handles = [...this.workers.values()];
    const results = await Promise.allSettled(handles.map((handle) => this.stopWorker(handle)));
    const failures = results.flatMap((result, index) => {
      const handle = handles[index];
      if (result.status === 'fulfilled' || handle === undefined) return [];
      return [{ workerId: handle.workerId, taskQueue: handle.taskQueue, errorType: errorTypeOf(result.reason) }];
    });
    if (failures.length > 0) throw new WorkerShutdownError({ failedCount: failures.length, shutdownErrors: failures });
  }

  getWorkerStats(): WorkerStats[] {
    return this.listWorkers().map((handle) => handle.getStats());
  }

  getWorkerByTaskQueue(taskQueue: string): WorkerHandle | undefined {
    return this.listWorkers().find((handle) => handle.taskQueue === taskQueue);
  }

  listWorkers(): WorkerHandle[] {
    return [...this.workers.values()];
  }

  async close(): Promise<void> {
    try {
      await this.shutdownAllWorkers();
    } finally {
      const connecting = this.connecting;
      this.connecting = undefined;
      const connection = await connecting?.catch(() => undefined);
      await connection?.close().catch(() => undefined);
    }
  }

  onModuleDestroy(): Promise<void> {
    return this.close();
  }

  private connection(): Promise<NativeConnection> {
    this.connecting ??= NativeConnection.connect(nativeConnectionOptions(this.config)).catch((error: unknown) => {
      this.connecting = undefined;
      throw error;
    });
    return this.connecting;
  }

  private async workerOptions(taskQueue: string, identity: string, options: StartWorkerOptions): Promise<WorkerOptions> {
    const { interceptors, tracing } = this.options;
    return {
      ...workerTuning(this.config, options),
      ...workerTracingOptions(interceptors, tracingEnabled(this.options), tracing),
      ...(options.workflowsPath === undefined
        ? {}
        : { workflowsPath: options.workflowsPath, bundlerOptions: workflowBundlerOptions(this.config) }),
      ...(options.workflowBundle === undefined ? {} : { workflowBundle: options.workflowBundle }),
      ...(this.options.dataConverter === undefined ? {} : { dataConverter: this.options.dataConverter }),
      connection: await this.connection(),
      namespace: this.config.NAMESPACE,
      activities: { ...this.discovered(), ...activityMap(options.activities) },
      taskQueue,
      identity,
    };
  }
}
