import assert from 'node:assert/strict';
import { TemporalWorkerHandle } from '@archinest/temporal';
import type { TemporalAdapter, WorkerHandle } from '@archinest/temporal';
import { Given, Then, When } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { eventually } from '../test_helpers.js';
import {
  createAdapter,
  createManager,
  lastWorker,
  managerOf,
  startWorker,
  temporalConfig,
  unique,
} from './temporal_support.js';

interface Counts {
  starts: number;
  activities: number;
}

Given('a Temporal adapter and worker manager are configured with a counting interceptor', function (this: ScenarioContext) {
  const counts: Counts = { starts: 0, activities: 0 };
  const interceptors = {
    client: [
      {
        start: <Input, Output>(input: Input, next: (value: Input) => Output): Output => {
          counts.starts += 1;
          return next(input);
        },
      },
    ],
    activity: [
      () => ({
        inbound: {
          execute: <Input, Output>(input: Input, next: (value: Input) => Output): Output => {
            counts.activities += 1;
            return next(input);
          },
        },
      }),
    ],
  };
  this.store('temporal_counts', counts);
  createAdapter(this, temporalConfig(), { interceptors });
  createManager(this, temporalConfig(), { interceptors });
});

Then(
  'the counting interceptor should have seen {int} workflow start and {int} activity execution',
  function (this: ScenarioContext, starts: number, activities: number) {
    assert.deepEqual(this.require<Counts>('temporal_counts'), { starts, activities });
  },
);

When('I start a worker for task queue {string} with workflows and activities', async function (this: ScenarioContext, queue: string) {
  await startWorker(this, queue);
});

When(
  'I start a worker for task queue {string} in deployment {string} with build id {string}',
  async function (this: ScenarioContext, queue: string, deploymentName: string, buildId: string) {
    await startWorker(this, queue, {
      deploymentOptions: {
        useWorkerVersioning: true,
        version: { deploymentName: unique(this, deploymentName), buildId },
        defaultVersioningBehavior: 'PINNED',
      },
    });
  },
);

Given(
  'a Temporal worker manager is configured with poller autoscaling and {int} activities per second',
  function (this: ScenarioContext, rate: number) {
    const config = temporalConfig();
    config.WORKER.POLLER_AUTOSCALING = true;
    config.WORKER.MAX_ACTIVITIES_PER_SECOND = rate;
    createManager(this, config);
  },
);

Given('a Temporal worker manager is configured with eager activity reservations set to {word}', function (this: ScenarioContext, value: string) {
  const config = temporalConfig();
  if (value !== 'none') config.WORKER.MAX_EAGER_ACTIVITY_RESERVATIONS = Number(value);
  createManager(this, config);
});

Then('the worker should reserve {int} eager activities per workflow task', function (this: ScenarioContext, expected: number) {
  const { worker } = lastWorker(this) as TemporalWorkerHandle;
  const options = Reflect.get(worker, 'options') as { maxEagerActivityReservationsPerWorkflowTask?: number };
  assert.equal(options.maxEagerActivityReservationsPerWorkflowTask, expected);
});

Then('the worker should be running', function (this: ScenarioContext) {
  assert.equal(lastWorker(this).isRunning, true);
});

Then('the worker should have {int} or more registered workflows', function (this: ScenarioContext, count: number) {
  assert.ok(lastWorker(this).workflows.length >= count);
});

Then('the worker should have {int} or more registered activities', function (this: ScenarioContext, count: number) {
  assert.ok(lastWorker(this).activities.length >= count);
});

Then('the worker manager should have {int} workers', function (this: ScenarioContext, count: number) {
  assert.equal(managerOf(this).workerCount, count);
});

Then('each worker should be on a different task queue', function (this: ScenarioContext) {
  const queues = managerOf(this)
    .listWorkers()
    .map((worker) => worker.taskQueue);
  assert.equal(new Set(queues).size, queues.length);
});

Then('the worker should have build_id {string}', function (this: ScenarioContext, buildId: string) {
  assert.equal(lastWorker(this).buildId, buildId);
});

When('I stop the worker', async function (this: ScenarioContext) {
  await managerOf(this).stopWorker(lastWorker(this));
});

Then('the worker should be stopped', async function (this: ScenarioContext) {
  await eventually(() => Promise.resolve(lastWorker(this).isRunning ? undefined : true), {
    timeoutMs: 30_000,
    description: 'the worker to stop',
  });
});

When('the worker run ends without the handle', function (this: ScenarioContext) {
  (lastWorker(this) as TemporalWorkerHandle).worker.shutdown();
});

Then('the worker should have no run error', function (this: ScenarioContext) {
  assert.equal(lastWorker(this).runError, undefined);
});

When('I get worker statistics', function (this: ScenarioContext) {
  this.store('temporal_stats', managerOf(this).getWorkerStats());
});

Then('the worker stats should show worker is running', function (this: ScenarioContext) {
  assert.equal(this.require<{ isRunning: boolean }[]>('temporal_stats')[0]?.isRunning, true);
});

Then('the worker stats should show task queue {string}', function (this: ScenarioContext, queue: string) {
  assert.equal(this.require<{ taskQueue: string }[]>('temporal_stats')[0]?.taskQueue, queue);
});

When('I shutdown all workers', async function (this: ScenarioContext) {
  await managerOf(this).shutdownAllWorkers();
});

When('{int} callers get the client of a new Temporal adapter at once', async function (this: ScenarioContext, callers: number) {
  const adapter: TemporalAdapter = createAdapter(this);
  this.store('temporal_clients', await Promise.all(Array.from({ length: callers }, () => adapter.getClient())));
});

Then('they should all receive the same client', function (this: ScenarioContext) {
  assert.equal(new Set(this.require<unknown[]>('temporal_clients')).size, 1);
});

When('I stop a managed worker whose shutdown {}', async function (this: ScenarioContext, outcome: string) {
  const fails = outcome === 'times out';
  const stub = new TemporalWorkerHandle(
    { run: () => new Promise<void>(() => undefined), shutdown: () => undefined },
    {
      workerId: 'stubborn',
      taskQueue: 'stubborn-queue',
      identity: 'stubborn',
      buildId: undefined,
      workflows: [],
      activities: [],
      maxConcurrentWorkflowTasks: undefined,
      maxConcurrentActivities: undefined,
      gracefulShutdownSeconds: 0,
    },
  );
  Reflect.set(stub, 'stop', () => (fails ? Promise.reject(new Error('shutdown timed out')) : Promise.resolve()));
  Reflect.set(stub, 'running', fails);
  const workers = Reflect.get(managerOf(this), 'workers') as Map<string, WorkerHandle>;
  workers.set(stub.workerId, stub);
  this.onCleanup(() => void workers.delete(stub.workerId));
  await managerOf(this)
    .stopWorker(stub)
    .catch((error: unknown) => this.store('temporal_error', error));
});

Then('the manager should {word} the worker', function (this: ScenarioContext, tracking: string) {
  const workers = Reflect.get(managerOf(this), 'workers') as Map<string, WorkerHandle>;
  assert.equal(workers.has('stubborn'), tracking === 'keep');
});
