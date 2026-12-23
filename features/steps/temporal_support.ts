import { fileURLToPath } from 'node:url';
import { TemporalConfigSection } from '@archinest/core';
import { TemporalAdapter, TemporalWorkerManager } from '@archinest/temporal';
import type { StartWorkerOptions, TemporalAdapterOptions, WorkerHandle } from '@archinest/temporal';
import { Before } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { ContainerManager } from '../test_containers.js';
import * as activities from '../test_workflows/temporal_activities.js';

export const workflowsPath = fileURLToPath(new URL('../test_workflows/temporal_workflows.ts', import.meta.url));
export const changedWorkflowsPath = fileURLToPath(new URL('../test_workflows/temporal_changed_workflows.ts', import.meta.url));

let sequence = 0;

Before({ tags: '@needs-temporal' }, function (this: ScenarioContext) {
  sequence += 1;
  this.store('temporal_run', `${Date.now().toString(36)}-${sequence}`);
});

export function unique(world: ScenarioContext, name: string): string {
  return `${name}-${world.require<string>('temporal_run')}`;
}

export function temporalConfig(): TemporalConfigSection {
  const container = ContainerManager.get('temporal');
  const config = new TemporalConfigSection();
  config.HOST = container.host;
  config.PORT = container.port;
  config.TASK_QUEUE = 'test-queue';
  return config;
}

export function createAdapter(world: ScenarioContext, config = temporalConfig(), options: TemporalAdapterOptions = {}): TemporalAdapter {
  const adapter = new TemporalAdapter(config, options);
  world.store('temporal_adapter', adapter);
  world.onCleanup(() => adapter.close());
  return adapter;
}

export function createManager(
  world: ScenarioContext,
  config = temporalConfig(),
  options: TemporalAdapterOptions = {},
): TemporalWorkerManager {
  const manager = new TemporalWorkerManager(config, options);
  world.store('temporal_manager', manager);
  world.onCleanup(() => manager.close());
  return manager;
}

export const adapterOf = (world: ScenarioContext): TemporalAdapter => world.require<TemporalAdapter>('temporal_adapter');
export const managerOf = (world: ScenarioContext): TemporalWorkerManager => world.require<TemporalWorkerManager>('temporal_manager');
export const lastWorker = (world: ScenarioContext): WorkerHandle => world.require<WorkerHandle>('temporal_worker');

export async function startWorker(world: ScenarioContext, taskQueue: string, options: StartWorkerOptions = {}): Promise<WorkerHandle> {
  const handle = await managerOf(world).startWorker(taskQueue, { workflowsPath, activities: { ...activities }, ...options });
  world.store('temporal_worker', handle);
  world.store('temporal_queue', taskQueue);
  return handle;
}

export const queueOf = (world: ScenarioContext): string => world.get<string>('temporal_queue') ?? 'test-queue';

export const list = (value: string): string[] => (value === 'none' ? [] : value.split(','));
