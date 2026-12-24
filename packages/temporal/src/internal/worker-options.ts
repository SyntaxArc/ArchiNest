import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Workflow } from '@temporalio/common';
import type { NativeConnectionOptions, WorkerOptions, WorkflowBundleOption } from '@temporalio/worker';
import { BaseConfig, InvalidArgumentError } from '@archinest/core';
import type { TemporalConfigSection } from '@archinest/core';
import type { ActivityFunction, ActivityRegistration, StartWorkerOptions } from '../ports/worker.port.js';
import type { WorkflowDefaults } from '../workflow/index.js';
import { WORKFLOW_NAME } from '../workflow/decorators.js';
import { tlsOption } from './connection-options.js';

export function nativeConnectionOptions(config: TemporalConfigSection): NativeConnectionOptions {
  const options: NativeConnectionOptions = { address: `${config.HOST}:${config.PORT}` };
  const tls = tlsOption(config);
  if (tls !== undefined && tls !== null) options.tls = tls;
  if (config.API_KEY !== '') options.apiKey = config.API_KEY;
  if (Object.keys(config.RPC_METADATA).length > 0) options.metadata = { ...config.RPC_METADATA };
  options.keepAlive = { interval: config.KEEP_ALIVE.INTERVAL_MS, timeout: config.KEEP_ALIVE.TIMEOUT_MS };
  if (config.GRPC_COMPRESSION !== '') options.grpcCompression = { codec: config.GRPC_COMPRESSION };
  const { PAYLOADS_WARN_SIZE, MEMO_WARN_SIZE } = config;
  if (PAYLOADS_WARN_SIZE !== undefined || MEMO_WARN_SIZE !== undefined) {
    options.payloadLimits = {
      ...(PAYLOADS_WARN_SIZE === undefined ? {} : { payloadsWarnSize: PAYLOADS_WARN_SIZE }),
      ...(MEMO_WARN_SIZE === undefined ? {} : { memoWarnSize: MEMO_WARN_SIZE }),
    };
  }
  return options;
}

export function activityMap(activities: ActivityRegistration | undefined): Record<string, ActivityFunction> {
  if (activities === undefined) return {};
  if (!Array.isArray(activities)) return { ...activities };
  return Object.fromEntries(
    activities.map((activity) =>
      typeof activity === 'function' ? [activity.name, activity] : [activity.activityName, activity.asActivity()],
    ),
  );
}

export async function workflowsIn(path: string | undefined): Promise<Workflow[]> {
  if (path === undefined) return [];
  const module = (await import(pathToFileURL(path).href)) as Record<string, unknown>;
  const exported = Object.entries(module).filter((entry): entry is [string, Workflow] => typeof entry[1] === 'function');
  assertExportedByName(exported);
  return exported.map(([, workflow]) => workflow);
}

function assertExportedByName(exported: readonly [string, Workflow][]): void {
  const keys = new Set(exported.map(([key]) => key));
  for (const [key, workflow] of exported) {
    const name = Reflect.get(workflow, WORKFLOW_NAME) as string | undefined;
    if (name !== undefined && !keys.has(name)) {
      const message = `workflow "${name}" is exported as "${key}", export it as "${name}"`;
      throw new InvalidArgumentError({ argument: 'workflowsPath' }, { message });
    }
  }
}

export function defaultsFor(config: TemporalConfigSection): WorkflowDefaults {
  const { ACTIVITY, RETRY, WORKFLOW } = config;
  return {
    startToCloseTimeout: ACTIVITY.START_TO_CLOSE_TIMEOUT,
    ...(ACTIVITY.HEARTBEAT_TIMEOUT === undefined ? {} : { heartbeatTimeout: ACTIVITY.HEARTBEAT_TIMEOUT }),
    ...(WORKFLOW.EXECUTION_TIMEOUT === undefined ? {} : { executionTimeout: WORKFLOW.EXECUTION_TIMEOUT }),
    retry: {
      initialInterval: RETRY.INITIAL_INTERVAL,
      maximumAttempts: RETRY.MAXIMUM_ATTEMPTS,
      backoffCoefficient: RETRY.BACKOFF_COEFFICIENT,
      maximumInterval: RETRY.MAXIMUM_INTERVAL,
      nonRetryableErrorTypes: RETRY.NON_RETRYABLE_ERROR_TYPES,
    },
  };
}

const UNBAKED_DEFAULTS = 'typeof ARCHINEST_TEMPORAL_DEFAULTS';

interface Webpack {
  DefinePlugin: new (definitions: Record<string, string>) => unknown;
}

export async function assertBundledDefaults(bundle: WorkflowBundleOption | undefined): Promise<void> {
  if (bundle === undefined) return;
  const code = 'code' in bundle ? bundle.code : await readFile(bundle.codePath, 'utf8');
  if (!code.includes(UNBAKED_DEFAULTS)) return;
  const message = 'The workflow bundle lacks the TEMPORAL activity, retry and workflow settings: pass workflowBundlerOptions() to bundleWorkflowCode';
  throw new InvalidArgumentError({ argument: 'workflowBundle' }, { message });
}

export function workflowBundlerOptions(
  config: TemporalConfigSection = BaseConfig.globalConfig().TEMPORAL,
): NonNullable<WorkerOptions['bundlerOptions']> {
  const workerRequire = createRequire(createRequire(import.meta.url).resolve('@temporalio/worker'));
  const webpack = workerRequire('webpack') as Webpack;
  const definition = new webpack.DefinePlugin({ ARCHINEST_TEMPORAL_DEFAULTS: JSON.stringify(defaultsFor(config)) });
  const alias = { '@opentelemetry/api$': telemetryApiEntry() };
  return {
    webpackConfigHook: (bundle) => ({
      ...bundle,
      plugins: [...(bundle.plugins ?? []), definition as never],
      resolve: { ...bundle.resolve, alias: { ...(bundle.resolve?.alias as Record<string, string | false> | undefined), ...alias } },
    }),
  };
}

function telemetryApiEntry(): string {
  return fileURLToPath(import.meta.resolve('@opentelemetry/api'));
}

export function workerTuning(config: TemporalConfigSection, options: StartWorkerOptions): Partial<WorkerOptions> {
  const { WORKER } = config;
  const values: Partial<WorkerOptions> = {
    maxCachedWorkflows: WORKER.MAX_CACHED_WORKFLOWS,
    shutdownGraceTime: WORKER.GRACEFUL_SHUTDOWN_SECONDS * 1000,
    debugMode: WORKER.DEBUG_MODE,
    maxEagerActivityReservationsPerWorkflowTask: WORKER.DISABLE_EAGER_ACTIVITY_EXECUTION
      ? 0
      : (WORKER.MAX_EAGER_ACTIVITY_RESERVATIONS ?? 3),
    ...(WORKER.MAX_CONCURRENT_LOCAL_ACTIVITIES === undefined
      ? {}
      : { maxConcurrentLocalActivityExecutions: WORKER.MAX_CONCURRENT_LOCAL_ACTIVITIES }),
    ...(WORKER.MAX_ACTIVITIES_PER_SECOND === undefined ? {} : { maxActivitiesPerSecond: WORKER.MAX_ACTIVITIES_PER_SECOND }),
    ...(WORKER.MAX_TASK_QUEUE_ACTIVITIES_PER_SECOND === undefined
      ? {}
      : { maxTaskQueueActivitiesPerSecond: WORKER.MAX_TASK_QUEUE_ACTIVITIES_PER_SECOND }),
    ...(WORKER.POLLER_AUTOSCALING
      ? { workflowTaskPollerBehavior: { type: 'autoscaling' as const }, activityTaskPollerBehavior: { type: 'autoscaling' as const } }
      : {}),
    ...(options.maxConcurrentWorkflowTasks === undefined
      ? {}
      : { maxConcurrentWorkflowTaskExecutions: options.maxConcurrentWorkflowTasks }),
    ...(options.maxConcurrentActivities === undefined
      ? {}
      : { maxConcurrentActivityTaskExecutions: options.maxConcurrentActivities }),
    ...(options.tuner === undefined ? {} : { tuner: options.tuner }),
    ...(options.deploymentOptions === undefined ? {} : { workerDeploymentOptions: options.deploymentOptions }),
    ...(options.workflowFailureErrorTypes === undefined ? {} : { workflowFailureErrorTypes: options.workflowFailureErrorTypes }),
  };
  return values;
}
