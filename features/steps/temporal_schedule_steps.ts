import assert from 'node:assert/strict';
import { ScheduleOverlapPolicy, type ScheduleSpec } from '@temporalio/client';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import { NotFoundError } from '@archinest/core';
import type { ScenarioContext } from '../scenario_context.js';
import { captureError, errorName, eventually } from '../test_helpers.js';
import {
  adapterOf,
  createAdapter,
  createManager,
  queueOf,
  startWorker,
  temporalConfig,
  unique,
} from './temporal_support.js';

async function createSchedule(world: ScenarioContext, id: string, spec: ScheduleSpec, overlap?: ScheduleOverlapPolicy): Promise<void> {
  const scheduleId = unique(world, id);
  await adapterOf(world).createSchedule(scheduleId, 'ScheduledWorkflow', spec, queueOf(world), {
    ...(overlap === undefined ? {} : { schedulePolicy: { overlap } }),
  });
  world.store('temporal_schedule', scheduleId);
  world.onCleanup(async () => {
    await adapterOf(world)
      .deleteSchedule(scheduleId)
      .catch(() => undefined);
  });
}

const failure = (world: ScenarioContext): unknown => world.require('temporal_error');

async function attempt(world: ScenarioContext, operation: () => Promise<unknown>): Promise<void> {
  world.store('temporal_error', await captureError(operation));
}

When(
  'I create a schedule {string} for workflow {string} with interval {int} seconds',
  async function (this: ScenarioContext, id: string, _workflow: string, seconds: number) {
    await createSchedule(this, id, { intervals: [{ every: seconds * 1000 }] });
  },
);

When('I create a schedule {string} with interval spec:', async function (this: ScenarioContext, id: string, table: DataTable) {
  const values = Object.fromEntries(table.hashes().map((row) => [row['key'], Number(row['value'])]));
  await createSchedule(this, id, { intervals: [{ every: (values['interval'] ?? 0) * 1000, offset: (values['phase'] ?? 0) * 1000 }] });
});

When('I create a schedule {string} with cron spec {string}', async function (this: ScenarioContext, id: string, cron: string) {
  await createSchedule(this, id, { cronExpressions: [cron] });
});

When('I create a schedule {string} with overlap policy {string}', async function (this: ScenarioContext, id: string, policy: string) {
  await createSchedule(this, id, { intervals: [{ every: 60_000 }] }, ScheduleOverlapPolicy[policy as 'SKIP']);
});

Then(
  /^the schedule "([^"]*)" should have executed at least (\d+) times?$/,
  async function (this: ScenarioContext, id: string, count: string) {
    await eventually(
      async () => {
        const description = await adapterOf(this).describeSchedule(unique(this, id));
        return description.info.numActionsTaken >= Number(count) || undefined;
      },
      { timeoutMs: 30_000, description: 'the schedule to run' },
    );
  },
);

When('I pause schedule {string} with note {string}', async function (this: ScenarioContext, id: string, note: string) {
  await adapterOf(this).pauseSchedule(unique(this, id), note);
});

Then(/^schedule "([^"]*)" should (be|not be) paused$/, async function (this: ScenarioContext, id: string, state: string) {
  assert.equal((await adapterOf(this).describeSchedule(unique(this, id))).state.paused, state === 'be');
});

When('I unpause schedule {string}', async function (this: ScenarioContext, id: string) {
  await adapterOf(this).unpauseSchedule(unique(this, id));
});

When('I trigger schedule {string}', async function (this: ScenarioContext, id: string) {
  await adapterOf(this).triggerSchedule(unique(this, id));
});

Then('the schedule list should contain {string}', async function (this: ScenarioContext, id: string) {
  const scheduleId = unique(this, id);
  await eventually(
    async () => (await adapterOf(this).listSchedules()).some((schedule) => schedule.scheduleId === scheduleId) || undefined,
    { timeoutMs: 20_000, description: 'the schedule to be listed' },
  );
});

Then('the schedule should be created successfully', async function (this: ScenarioContext) {
  const scheduleId = this.require<string>('temporal_schedule');
  assert.equal((await adapterOf(this).describeSchedule(scheduleId)).scheduleId, scheduleId);
});

When('I stop schedule {string}', async function (this: ScenarioContext, id: string) {
  await adapterOf(this).deleteSchedule(unique(this, id));
});

Then('the schedule {string} should be stopped', async function (this: ScenarioContext, id: string) {
  await eventually(
    async () => {
      const error = await captureError(() => adapterOf(this).describeSchedule(unique(this, id)));
      return error instanceof NotFoundError || undefined;
    },
    { timeoutMs: 20_000, description: 'the schedule to be gone' },
  );
});

async function executeWithTimeout(world: ScenarioContext, workflow: string, arg: unknown, options: Record<string, number>): Promise<void> {
  try {
    const value = await adapterOf(world).executeWorkflow(workflow, arg, {
      taskQueue: queueOf(world),
      workflowId: unique(world, workflow),
      ...options,
    });
    world.store('temporal_result', value);
  } catch (error) {
    world.store('temporal_result', error);
  }
}

When(
  'I execute workflow {string} with argument {int} and execution timeout {int} seconds',
  async function (this: ScenarioContext, workflow: string, value: number, executionTimeout: number) {
    await executeWithTimeout(this, workflow, value, { executionTimeout });
  },
);

When(
  'I execute workflow {string} with argument {int} and run timeout {int} seconds',
  async function (this: ScenarioContext, workflow: string, value: number, runTimeout: number) {
    await executeWithTimeout(this, workflow, value, { runTimeout });
  },
);

Then(/^the workflow should timeout with (execution|run) timeout error$/, function (this: ScenarioContext, _kind: string) {
  const error = this.require<Error>('temporal_result');
  assert.equal(errorName(error), 'WorkflowFailedError');
  assert.equal(errorName(error.cause), 'TimeoutFailure');
});

When(
  'I execute workflow {string} with argument true and max attempts {int}',
  async function (this: ScenarioContext, workflow: string, attempts: number) {
    const handle = await (await adapterOf(this).getClient()).workflow.start(workflow, {
      workflowId: unique(this, workflow),
      taskQueue: queueOf(this),
      args: [true, attempts],
    });
    this.store('temporal_result', await handle.result());
  },
);

Then('the workflow result should contain {string}', function (this: ScenarioContext, text: string) {
  const value = this.require<unknown>('temporal_result');
  assert.ok(String(value).toLowerCase().includes(text.toLowerCase()), String(value));
});

Then('the workflow should complete successfully', function (this: ScenarioContext) {
  assert.ok(!(this.require('temporal_result') instanceof Error));
});

Given('a Temporal adapter with invalid server configuration', function (this: ScenarioContext) {
  const config = temporalConfig();
  config.HOST = '127.0.0.1';
  config.PORT = 1;
  config.CONNECT_TIMEOUT = 2;
  createAdapter(this, config);
});

When('I try to execute workflow {string} with argument {string}', async function (this: ScenarioContext, workflow: string, value: string) {
  await attempt(this, () => adapterOf(this).executeWorkflow(workflow, value));
});

Then('I should receive a connection error', function (this: ScenarioContext) {
  assert.ok(failure(this) instanceof Error);
});

Then('the error should be the ArchiPy {word}', function (this: ScenarioContext, name: string) {
  assert.equal(errorName(failure(this)), name);
});

Then('the error additional data should hold the error type but not the raw SDK error', function (this: ScenarioContext) {
  const { details } = failure(this) as { details: Record<string, unknown> };
  assert.equal(typeof details['errorType'], 'string');
  assert.ok(Object.values(details).every((value) => !(value instanceof Error)));
});

When('I try to start workflow {string} with argument {string}', async function (this: ScenarioContext, workflow: string, value: string) {
  await attempt(this, async () => {
    const handle = await adapterOf(this).startWorkflow(workflow, value, {
      taskQueue: queueOf(this),
      workflowId: unique(this, workflow),
      executionTimeout: 5,
    });
    await handle.result();
  });
});

Then('I should receive a workflow not found error', function (this: ScenarioContext) {
  assert.ok(failure(this) instanceof Error);
});

When('I try to get workflow handle for {string}', async function (this: ScenarioContext, id: string) {
  await attempt(this, () => adapterOf(this).describeWorkflow(unique(this, id)));
});

When('I try to send signal {string} with value {int} to workflow {string}', async function (this: ScenarioContext, signal: string, value: number, id: string) {
  await attempt(this, () => adapterOf(this).signalWorkflow(unique(this, id), signal, value));
});

When('I try to list workflows with query {string}', async function (this: ScenarioContext, query: string) {
  await attempt(this, () => adapterOf(this).listWorkflows({ query }));
});

When('I try to start workflow {string} with workflow id {string} again', async function (this: ScenarioContext, workflow: string, id: string) {
  await attempt(this, () => adapterOf(this).startWorkflow(workflow, undefined, { workflowId: unique(this, id), taskQueue: queueOf(this) }));
});

Then('the AlreadyExistsError should carry the run ids of the running workflow', function (this: ScenarioContext) {
  const { details } = failure(this) as { details: Record<string, unknown> };
  assert.equal(typeof details['run_id'], 'string');
  assert.equal(details['first_run_id'], details['run_id']);
});

When('I try to start a worker with empty task queue', async function (this: ScenarioContext) {
  await attempt(this, () => startWorker(this, ''));
});

Then('I should receive a worker configuration error', function (this: ScenarioContext) {
  assert.equal(errorName(failure(this)), 'WorkerConnectionError');
});

When('I execute workflow {string} with names:', async function (this: ScenarioContext, workflow: string, table: DataTable) {
  await executeWithTimeout(this, workflow, table.hashes().map((row) => row['name']), {});
});

Then('the workflow result should contain {int} greetings', function (this: ScenarioContext, count: number) {
  assert.equal(this.require<string[]>('temporal_result').length, count);
});

When('I execute workflow {string} with data:', async function (this: ScenarioContext, workflow: string, table: DataTable) {
  const data = Object.fromEntries(table.hashes().map((row) => [row['key'] ?? '', row['value']]));
  await executeWithTimeout(this, workflow, data, {});
});

Then('the workflow result should contain processed data', function (this: ScenarioContext) {
  assert.equal(this.require<{ processed: boolean }>('temporal_result').processed, true);
});

Then('the processed data should have item count {int}', function (this: ScenarioContext, count: number) {
  assert.equal(this.require<{ item_count: number }>('temporal_result').item_count, count);
});

Given('Temporal adapter is configured with client identity {string}', function (this: ScenarioContext, identity: string) {
  const config = temporalConfig();
  config.CLIENT_IDENTITY = identity;
  createAdapter(this, config);
});

Given('a Temporal worker manager is configured with worker debug mode enabled', function (this: ScenarioContext) {
  const config = temporalConfig();
  config.WORKER.DEBUG_MODE = true;
  createManager(this, config);
});

Then('the temporal adapter config should have client identity {string}', function (this: ScenarioContext, identity: string) {
  assert.equal(adapterOf(this).config.CLIENT_IDENTITY, identity);
});

Then('the temporal worker manager config should have debug mode enabled', function (this: ScenarioContext) {
  assert.equal(this.require<{ config: { WORKER: { DEBUG_MODE: boolean } } }>('temporal_manager').config.WORKER.DEBUG_MODE, true);
});

