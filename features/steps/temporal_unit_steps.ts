import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';
import { ApplicationFailure, defaultFailureConverter, defaultPayloadConverter } from '@temporalio/common';
import { MockActivityEnvironment, TestWorkflowEnvironment } from '@temporalio/testing';
import { Runtime, Worker } from '@temporalio/worker';
import { Given, Then, When } from '@cucumber/cucumber';
import * as core from '@archinest/core';
import { TemporalConfigSection } from '@archinest/core';
import type { TransactionRunner } from '@archinest/core';
import { TransactionalActivity, BaseActivity, TemporalAdapter, TemporalRuntimeManager } from '@archinest/temporal';
import type { ScenarioContext } from '../scenario_context.js';
import { captureError, errorName } from '../test_helpers.js';
import {
  adapterOf,
  changedWorkflowsPath,
  queueOf,
  startWorker,
  unique,
  workflowsPath,
} from './temporal_support.js';

const METRICS = { metricsEnabled: true, otlpEndpoint: 'http://localhost:4317' };

When('I build a Temporal Runtime exporting metrics to {string}', async function (this: ScenarioContext, endpoint: string) {
  const manager = new TemporalRuntimeManager();
  this.store('temporal_error', await captureError(() => Promise.resolve().then(() => manager.getRuntime({ ...METRICS, otlpEndpoint: endpoint }))));
});

Then('building the Temporal Runtime should raise a ConfigurationError', function (this: ScenarioContext) {
  assert.equal(errorName(this.require('temporal_error')), 'ConfigurationError');
});

When('I request a Temporal Runtime again with different settings', function (this: ScenarioContext) {
  const warnings: string[] = [];
  const original = Object.getOwnPropertyDescriptor(Logger.prototype, 'warn');
  Logger.prototype.warn = (message: unknown): void => void warnings.push(String(message));
  try {
    const manager = new TemporalRuntimeManager(() => ({}) as Runtime);
    const first = manager.getRuntime(METRICS);
    this.store('temporal_reused', manager.getRuntime({ ...METRICS, globalTags: { team: 'core' } }) === first);
  } finally {
    if (original !== undefined) Object.defineProperty(Logger.prototype, 'warn', original);
  }
  this.store('temporal_warnings', warnings);
});

Then('a warning should name the ignored Temporal Runtime settings', function (this: ScenarioContext) {
  assert.equal(this.require('temporal_reused'), true);
  assert.ok(this.require<string[]>('temporal_warnings').some((warning) => warning.includes('globalTags')));
});

Then('the Temporal runtime manager should reuse one runtime until it is reset', function () {
  const manager = new TemporalRuntimeManager(() => ({}) as Runtime);
  const first = manager.getRuntime(METRICS);
  assert.equal(manager.getRuntime(METRICS), first);
  manager.resetRuntime();
  assert.notEqual(manager.getRuntime(METRICS), first);
});

class Raising extends BaseActivity<string, string> {
  constructor(
    private readonly failure: Error,
    protected override readonly redactRetryableErrors = false,
  ) {
    super();
  }

  protected doExecute(): Promise<string> {
    return Promise.reject(this.failure);
  }
}

function archiError(name: string, message?: string): Error {
  const type = (core as unknown as Record<string, new (details: undefined, options: { message?: string }) => Error>)[name];
  assert.ok(type, `no error class ${name}`);
  return new type(undefined, message === undefined ? {} : { message });
}

async function raise(activity: Raising): Promise<unknown> {
  return captureError(() => new MockActivityEnvironment().run(activity.asActivity(), 'input'));
}

When('a base activity raising {word} runs in an activity environment', async function (this: ScenarioContext, name: string) {
  this.store('temporal_error', await raise(new Raising(archiError(name))));
});

Then(/^the activity failure should be (non-retryable|left to the retry policy)$/, function (this: ScenarioContext, outcome: string) {
  const error = this.require<unknown>('temporal_error');
  assert.equal(error instanceof ApplicationFailure && error.nonRetryable === true, outcome === 'non-retryable');
});

When(
  /^an activity raising (\w+) with redaction (on|off) fails and its failure is converted$/,
  async function (this: ScenarioContext, name: string, redaction: string) {
    const error = await raise(new Raising(archiError(name, 'card 4111111111111111 refused'), redaction === 'on'));
    const failure = defaultFailureConverter.errorToFailure(error as Error, defaultPayloadConverter);
    this.store('temporal_failure', JSON.stringify(failure));
  },
);

Then(/^the converted failure should (contain|not contain) the card number$/, function (this: ScenarioContext, visibility: string) {
  assert.equal(this.require<string>('temporal_failure').includes('4111111111111111'), visibility === 'contain');
});

class FirstPlainActivity extends BaseActivity<string, string> {
  protected doExecute(input: string): Promise<string> {
    return Promise.resolve(input);
  }
}

class SecondPlainActivity extends FirstPlainActivity {}

class FirstAtomicActivity extends TransactionalActivity<string, string> {
  protected doExecute(input: string): Promise<string> {
    return Promise.resolve(input);
  }
}

class SecondAtomicActivity extends FirstAtomicActivity {}

When(/^I read the activity names registered for the (plain|atomic) activity subclasses$/, function (this: ScenarioContext, kind: string) {
  const runner: TransactionRunner = { run: (operation) => operation() };
  const pair =
    kind === 'plain' ? [new FirstPlainActivity(), new SecondPlainActivity()] : [new FirstAtomicActivity(runner), new SecondAtomicActivity(runner)];
  this.store('temporal_names', pair.map((activity) => activity.activityName));
});

Then('the activity names should be distinct and the later one should be {}', function (this: ScenarioContext, later: string) {
  const [first, second] = this.require<string[]>('temporal_names');
  assert.notEqual(first, second);
  assert.equal(second, later);
});

When('I resolve a workflow timeout override of {word} against a configured {int} seconds', function (this: ScenarioContext, override: string, configured: number) {
  const config = new TemporalConfigSection();
  config.WORKFLOW.EXECUTION_TIMEOUT = configured;
  const options = new TemporalAdapter(config).startOptions('id', undefined, {
    ...(override === 'none' ? {} : { executionTimeout: Number(override) }),
  });
  this.store('temporal_timeout', options.workflowExecutionTimeout);
});

Then('the resolved workflow timeout should be {word}', function (this: ScenarioContext, resolved: string) {
  assert.equal(this.get('temporal_timeout'), resolved === 'none' ? undefined : Number(resolved) * 1000);
});

Given('a worker is started for task queue {string} that fails workflows on ValueError', async function (this: ScenarioContext, queue: string) {
  await startWorker(this, queue, { workflowFailureErrorTypes: { '*': ['RangeError'] } });
});

Then('the workflow execution should fail', function (this: ScenarioContext) {
  assert.equal(errorName(this.require('temporal_result')), 'WorkflowFailedError');
});

When(
  /^I replay the history of workflow "([^"]*)" with (the same definition|a changed activity call)$/,
  async function (this: ScenarioContext, id: string, definition: string) {
    const handle = await adapterOf(this).getWorkflowHandle(unique(this, id));
    const history = await handle.fetchHistory();
    const path = definition === 'the same definition' ? workflowsPath : changedWorkflowsPath;
    this.store('temporal_replay', await captureError(() => Worker.runReplayHistory({ workflowsPath: path }, history)));
  },
);

Then(/^the replay should be (deterministic|nondeterministic)$/, function (this: ScenarioContext, outcome: string) {
  const failure = this.get('temporal_replay');
  if (outcome === 'deterministic') assert.equal(failure, undefined);
  else assert.equal(errorName(failure), 'DeterminismViolationError');
});

When(
  'I run DailyReminderWorkflow for {int} days in a time-skipping test environment',
  async function (this: ScenarioContext, days: number) {
    const environment = await TestWorkflowEnvironment.createTimeSkipping();
    this.onCleanup(() => environment.teardown());
    const worker = await Worker.create({ connection: environment.nativeConnection, taskQueue: queueOf(this), workflowsPath });
    const value = await worker.runUntil(
      environment.client.workflow.execute('DailyReminderWorkflow', { workflowId: unique(this, 'daily'), taskQueue: queueOf(this), args: [days] }),
    );
    this.store('temporal_result', value);
  },
);

Then('the time-skipping result should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.require('temporal_result'), expected);
});

Then('the activities scheduled by workflow {string} should have no heartbeat timeout', async function (this: ScenarioContext, id: string) {
  const handle = await adapterOf(this).getWorkflowHandle(unique(this, id));
  const history = await handle.fetchHistory();
  const scheduled = (history.events ?? []).flatMap((event) => event.activityTaskScheduledEventAttributes ?? []);
  assert.ok(scheduled.length > 0);
  for (const attributes of scheduled) assert.equal(Number(attributes.heartbeatTimeout?.seconds ?? 0), 0);
});

When('I start workflow {string} with argument {string} and no workflow id', async function (this: ScenarioContext, workflow: string, value: string) {
  const handle = await adapterOf(this).startWorkflow(workflow, value, { taskQueue: queueOf(this) });
  this.store('temporal_handle', handle);
});

Then('the generated workflow id should be a version 7 UUID', function (this: ScenarioContext) {
  const { workflowId } = this.require<{ workflowId: string }>('temporal_handle');
  assert.match(workflowId, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

class CacheKeyActivity extends BaseActivity<string, string> {
  keyFor(input: string): string {
    return this.getCacheKey(input);
  }

  protected doExecute(input: string): Promise<string> {
    return Promise.resolve(input);
  }
}

When('I build the activity cache key for input {string}', function (this: ScenarioContext, input: string) {
  this.store('temporal_key', new CacheKeyActivity().keyFor(input));
});

Then('the activity cache key should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.require('temporal_key'), expected);
});

When(/^a Temporal adapter is built with (\w+) set to (\S+)$/, function (this: ScenarioContext, setting: string, value: string) {
  const config = new TemporalConfigSection();
  if (value !== 'none') {
    if (setting === 'CONNECT_TIMEOUT') config.CONNECT_TIMEOUT = Number(value);
    else config.GRPC_COMPRESSION = value.replaceAll('"', '') as 'gzip';
  }
  this.store('temporal_options', new TemporalAdapter(config).connectionOptions());
});

Then('its client option {word} should be {}', function (this: ScenarioContext, option: string, expected: string) {
  const options = this.require<{ connectTimeout?: number; channelArgs: Record<string, number> }>('temporal_options');
  const compression = options.channelArgs['grpc.default_compression_algorithm'];
  const names: Record<number, string> = { 0: 'identity', 2: 'gzip' };
  const actual =
    option === 'connect_timeout'
      ? options.connectTimeout === undefined
        ? 'absent'
        : `${options.connectTimeout} ms`
      : compression === undefined
        ? 'absent'
        : names[compression];
  assert.equal(actual, expected);
});
