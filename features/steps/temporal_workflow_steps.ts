import assert from 'node:assert/strict';
import type { WorkflowExecutionDescription, WorkflowExecutionInfo, WorkflowHandle } from '@temporalio/client';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { captureError, errorName, eventually } from '../test_helpers.js';
import { adapterOf, createAdapter, createManager, list, queueOf, startWorker, unique } from './temporal_support.js';

const argumentOf = (value: string): unknown => (/^\d+$/.test(value) ? Number(value) : value === 'true' ? true : value);

async function start(world: ScenarioContext, workflow: string, arg?: unknown, id?: string): Promise<WorkflowHandle> {
  const workflowId = unique(world, id ?? `${workflow}-${world.get<number>('temporal_started') ?? 0}`);
  world.store('temporal_started', (world.get<number>('temporal_started') ?? 0) + 1);
  const handle = await adapterOf(world).startWorkflow(workflow, arg, { workflowId, taskQueue: queueOf(world) });
  world.store('temporal_handle', handle);
  return handle;
}

async function execute(world: ScenarioContext, workflow: string, arg: unknown, options: Record<string, unknown> = {}): Promise<void> {
  const workflowId = (options['workflowId'] as string | undefined) ?? unique(world, `${workflow}-${String(Math.random()).slice(2, 8)}`);
  try {
    const result = await adapterOf(world).executeWorkflow(workflow, arg, { taskQueue: queueOf(world), ...options, workflowId });
    world.store('temporal_result', result);
  } catch (error) {
    world.store('temporal_result', error);
  }
}

const result = <T>(world: ScenarioContext): T => world.require<T>('temporal_result');

async function status(world: ScenarioContext, id: string): Promise<string> {
  const workflowId = unique(world, id);
  return eventually(
    async () => {
      const name = (await adapterOf(world).describeWorkflow(workflowId)).status.name;
      return name === 'RUNNING' ? undefined : name;
    },
    { timeoutMs: 30_000, description: `workflow ${workflowId} to end` },
  );
}

Given('a Temporal test container is running', function () {
  return undefined;
});

Given('a Temporal adapter is configured', function (this: ScenarioContext) {
  createAdapter(this);
});

Given('a Temporal worker manager is configured', function (this: ScenarioContext) {
  createManager(this);
});

Given('a worker is started for task queue {string} with {word}', async function (this: ScenarioContext, queue: string, _workflow: string) {
  await startWorker(this, queue);
});

When('I execute workflow {string} with argument {string}', async function (this: ScenarioContext, workflow: string, value: string) {
  await execute(this, workflow, argumentOf(value));
});

When('I execute workflow {string} with argument {int}', async function (this: ScenarioContext, workflow: string, value: number) {
  await execute(this, workflow, value);
});

When(
  'I execute workflow {string} with argument {string} and workflow id {string}',
  async function (this: ScenarioContext, workflow: string, value: string, id: string) {
    await execute(this, workflow, value, { workflowId: unique(this, id) });
  },
);

When('I execute workflow {string} on task queue {string}', async function (this: ScenarioContext, workflow: string, queue: string) {
  await execute(this, workflow, undefined, { taskQueue: queue, executionTimeout: 30 });
});

When(
  'I start workflow {string} with argument {string} and workflow id {string}',
  async function (this: ScenarioContext, workflow: string, value: string, id: string) {
    await start(this, workflow, value, id);
  },
);

When('I start workflow {string} with workflow id {string}', async function (this: ScenarioContext, workflow: string, id: string) {
  await start(this, workflow, undefined, id);
});

When(
  'I start workflow {string} with workflow id {string} twice using conflict policy USE_EXISTING',
  async function (this: ScenarioContext, workflow: string, id: string) {
    const options = { workflowId: unique(this, id), idConflictPolicy: 'USE_EXISTING' as const };
    const first = await adapterOf(this).startWorkflow(workflow, undefined, options);
    const second = await adapterOf(this).startWorkflow(workflow, undefined, options);
    this.store('temporal_runs', [first, second].map((handle) => (handle as { firstExecutionRunId?: string }).firstExecutionRunId));
    this.store('temporal_runs', [(await first.describe()).runId, (await second.describe()).runId]);
  },
);

Then('both starts should return the same run id', function (this: ScenarioContext) {
  const [first, second] = this.require<string[]>('temporal_runs');
  assert.equal(first, second);
});

Then('I should be able to get workflow handle for {string}', async function (this: ScenarioContext, id: string) {
  this.store('temporal_handle', await adapterOf(this).getWorkflowHandle(unique(this, id)));
});

Then('the workflow handle should have workflow id {string}', function (this: ScenarioContext, id: string) {
  assert.equal(this.require<WorkflowHandle>('temporal_handle').workflowId, unique(this, id));
});

Then('the workflow result should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(result(this), expected);
});

When('I cancel workflow {string}', async function (this: ScenarioContext, id: string) {
  await adapterOf(this).cancelWorkflow(unique(this, id));
});

When('I request cancellation of workflow {string} with reason {string}', async function (this: ScenarioContext, id: string, reason: string) {
  await adapterOf(this).cancelWorkflow(unique(this, id), undefined, reason);
});

Then('the cancel request of workflow {string} should carry reason {string}', async function (this: ScenarioContext, id: string, reason: string) {
  await status(this, id);
  const handle = await adapterOf(this).getWorkflowHandle(unique(this, id));
  const history = await handle.fetchHistory();
  const causes = (history.events ?? []).map((event) => event.workflowExecutionCancelRequestedEventAttributes?.cause);
  assert.ok(causes.includes(reason), `expected cancel reason ${reason}`);
});

Then('the workflow {string} should be cancelled', async function (this: ScenarioContext, id: string) {
  assert.equal(await status(this, id), 'CANCELLED');
});

When('I terminate workflow {string} with reason {string}', async function (this: ScenarioContext, id: string, reason: string) {
  await adapterOf(this).terminateWorkflow(unique(this, id), undefined, reason);
});

Then('the workflow {string} should be terminated', async function (this: ScenarioContext, id: string) {
  assert.equal(await status(this, id), 'TERMINATED');
});

Then('the workflow {string} should complete successfully', async function (this: ScenarioContext, id: string) {
  assert.equal(await status(this, id), 'COMPLETED');
});

async function listed(world: ScenarioContext, query: string, limit: number | undefined, minimum: number): Promise<void> {
  const found = await eventually(
    async () => {
      const executions = await adapterOf(world).listWorkflows({ query, ...(limit === undefined ? {} : { limit }) });
      return executions.length >= minimum ? executions : undefined;
    },
    { timeoutMs: 20_000, description: 'visible workflows' },
  );
  world.store('temporal_list', found);
}

When('I list workflows with query {string}', async function (this: ScenarioContext, query: string) {
  await listed(this, query, undefined, 1);
});

When('I list workflows with query {string} and limit {int}', async function (this: ScenarioContext, query: string, limit: number) {
  await listed(this, query, limit, 1);
});

Then('the workflow list should contain at least {int} workflow', function (this: ScenarioContext, count: number) {
  assert.ok(this.require<WorkflowExecutionInfo[]>('temporal_list').length >= count);
});

Then('the workflow list should contain exactly {int} workflow', function (this: ScenarioContext, count: number) {
  assert.equal(this.require<WorkflowExecutionInfo[]>('temporal_list').length, count);
});

When(
  'I execute workflow {string} with order {string} totalling {float}',
  async function (this: ScenarioContext, workflow: string, orderId: string, total: number) {
    const order = { order_id: orderId, total, placed_at: '2026-01-02T03:04:05.000Z' };
    this.store('temporal_order', order);
    await execute(this, workflow, order);
  },
);

Then('the echoed order should equal the sent order', function (this: ScenarioContext) {
  assert.deepEqual(result(this), this.require('temporal_order'));
});

When('I describe workflow {string}', async function (this: ScenarioContext, id: string) {
  this.store('temporal_description', await adapterOf(this).describeWorkflow(unique(this, id)));
});

Then('the workflow description should have workflow id {string}', function (this: ScenarioContext, id: string) {
  assert.equal(this.require<WorkflowExecutionDescription>('temporal_description').workflowId, unique(this, id));
});

Then('the workflow description should have type {string}', function (this: ScenarioContext, type: string) {
  assert.equal(this.require<WorkflowExecutionDescription>('temporal_description').type, type);
});

When(
  'I start workflow {string} with argument {int} and custom timeouts:',
  async function (this: ScenarioContext, workflow: string, value: number, table: DataTable) {
    const values = Object.fromEntries(table.hashes().map((row) => [row['key'], Number(row['value'])]));
    const handle = await adapterOf(this).startWorkflow(workflow, value, {
      workflowId: unique(this, 'timeouts'),
      taskQueue: queueOf(this),
      executionTimeout: values['execution_timeout'],
      runTimeout: values['run_timeout'],
      taskTimeout: values['task_timeout'],
    });
    this.store('temporal_handle', handle);
  },
);

When(
  'I start workflow {string} with argument {string} and metadata:',
  async function (this: ScenarioContext, workflow: string, value: string, table: DataTable) {
    const rows = table.hashes();
    const memo = Object.fromEntries(rows.filter((row) => row['type'] === 'memo').map((row) => [row['value'], row['value']]));
    const handle = await adapterOf(this).startWorkflow(workflow, value, {
      workflowId: unique(this, 'metadata'),
      taskQueue: queueOf(this),
      memo,
    });
    this.store('temporal_handle', handle);
  },
);

Then('the workflow should start successfully', async function (this: ScenarioContext) {
  assert.ok((await this.require<WorkflowHandle>('temporal_handle').describe()).runId);
});

When('I send signal {string} to workflow {string}', async function (this: ScenarioContext, signal: string, id: string) {
  await adapterOf(this).signalWorkflow(unique(this, id), signal);
});

When('I send signal {string} with value {int} to workflow {string}', async function (this: ScenarioContext, signal: string, value: number, id: string) {
  await adapterOf(this).signalWorkflow(unique(this, id), signal, value);
});

When('I send signal {string} with value {string} to workflow {string}', async function (this: ScenarioContext, signal: string, value: string, id: string) {
  await adapterOf(this).signalWorkflow(unique(this, id), signal, value);
});

When('I send signals to workflow {string}:', async function (this: ScenarioContext, id: string, table: DataTable) {
  for (const row of table.hashes()) {
    await adapterOf(this).signalWorkflow(unique(this, id), row['signal_name'] ?? '', argumentOf(row['value'] ?? ''));
  }
});

When('I query workflow {string} with query {string}', async function (this: ScenarioContext, id: string, query: string) {
  this.store('temporal_query', await adapterOf(this).queryWorkflow(unique(this, id), query));
});

Then('the query result should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(this.require('temporal_query'), expected);
});

Then('the query result should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.require('temporal_query'), expected);
});

When(
  /^I execute the order saga with payment succeeding on attempt (\d+) and shipping failure (true|false)$/,
  async function (this: ScenarioContext, attempt: string, failure: string) {
    await execute(this, 'OrderSagaWorkflow', {
      order_id: unique(this, 'order'),
      payment_succeeds_on_attempt: Number(attempt),
      fail_shipping: failure === 'true',
    });
  },
);

When(
  /^I start the order saga "([^"]*)" with payment succeeding on attempt (\d+) and shipping failure (true|false) requiring approval$/,
  async function (this: ScenarioContext, id: string, attempt: string, failure: string) {
    const order = {
      order_id: unique(this, id),
      payment_succeeds_on_attempt: Number(attempt),
      fail_shipping: failure === 'true',
      require_approval: true,
    };
    await start(this, 'OrderSagaWorkflow', order, id);
  },
);

When('I add the note {string} to the order saga {string}', async function (this: ScenarioContext, note: string, id: string) {
  const handle = await adapterOf(this).getWorkflowHandle(unique(this, id));
  this.store('temporal_update', await handle.executeUpdate('add_note', { args: [note] }));
});

When('I add the note {string} to a new order saga {string} with update-with-start', async function (this: ScenarioContext, note: string, id: string) {
  const client = await adapterOf(this).getClient();
  const { WithStartWorkflowOperation } = await import('@temporalio/client');
  const operation = new WithStartWorkflowOperation('OrderSagaWorkflow', {
    workflowId: unique(this, id),
    taskQueue: queueOf(this),
    args: [{ order_id: unique(this, id) }],
    workflowIdConflictPolicy: 'FAIL',
  });
  const update = await client.workflow.executeUpdateWithStart('add_note', { args: [note], startWorkflowOperation: operation });
  this.store('temporal_update', update);
  this.store('temporal_handle', await operation.workflowHandle());
});

When('I try to add a blank note to the order saga {string}', async function (this: ScenarioContext, id: string) {
  const handle = await adapterOf(this).getWorkflowHandle(unique(this, id));
  this.store('temporal_rejection', await captureError(() => handle.executeUpdate('add_note', { args: ['  '] })));
});

Then('the blank note should be rejected by the update validator', function (this: ScenarioContext) {
  assert.equal(errorName(this.get('temporal_rejection')), 'WorkflowUpdateFailedError');
});

Then('the update result should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(this.require('temporal_update'), expected);
});

interface Saga {
  status: string;
  steps: string[];
  compensations: string[];
}

function assertSaga(state: Saga, expected: string, steps: string, compensations: string): void {
  assert.equal(state.status, expected);
  assert.deepEqual(state.steps, list(steps));
  assert.deepEqual(state.compensations, list(compensations));
}

Then(
  /^the order saga should end (\w+) after steps (\S+) with compensations (\S+)$/,
  async function (this: ScenarioContext, expected: string, steps: string, compensations: string) {
    const state = this.get<Saga>('temporal_result') ?? ((await this.require<WorkflowHandle>('temporal_handle').result()) as Saga);
    assertSaga(state, expected, steps, compensations);
  },
);

Then(
  /^the order saga "([^"]*)" should end (\w+) after steps (\S+) with compensations (\S+)$/,
  async function (this: ScenarioContext, id: string, expected: string, steps: string, compensations: string) {
    const handle = await adapterOf(this).getWorkflowHandle(unique(this, id));
    assertSaga((await handle.result()) as Saga, expected, steps, compensations);
  },
);


Then(
  'listing completed {string} runs on the queue {string} page by page should give {int} different runs',
  async function (this: ScenarioContext, workflow: string, queue: string, count: number) {
    const query = `WorkflowType='${workflow}' AND TaskQueue='${queue}' AND ExecutionStatus='Completed'`;
    const adapter = adapterOf(this);
    await eventually(async () => (await adapter.listWorkflows({ query })).length >= count || undefined, {
      timeoutMs: 20_000,
      description: 'visible workflows',
    });
    const seen = new Set<string>();
    let nextPageToken: Uint8Array | undefined;
    for (let page = 0; page < count; page += 1) {
      const listing = await adapter.iterWorkflows({
        query,
        pageSize: 1,
        limit: 1,
        ...(nextPageToken === undefined ? {} : { nextPageToken }),
      });
      for await (const execution of listing) seen.add(execution.runId);
      nextPageToken = listing.nextPageToken;
    }
    assert.equal(seen.size, count);
  },
);
