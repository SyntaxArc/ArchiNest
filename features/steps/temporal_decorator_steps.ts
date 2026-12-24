import 'reflect-metadata';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Given, Then, When } from '@cucumber/cucumber';
import { Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TransactionRunner } from '@archinest/core';
import { Activity, TemporalAdapter, TemporalModule, TemporalWorkerManager, TransactionalActivity, workflowBundlerOptions } from '@archinest/temporal';
import { bundleWorkflowCode } from '@temporalio/worker';
import { OrderWorkflow } from '../test_workflows/temporal_decorated_workflows.js';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf, createManager, managerOf, queueOf, temporalConfig, unique } from './temporal_support.js';

const decoratedWorkflowsPath = fileURLToPath(new URL('../test_workflows/temporal_decorated_workflows.ts', import.meta.url));
const defaultsWorkflowsPath = fileURLToPath(new URL('../test_workflows/temporal_defaults_workflows.ts', import.meta.url));

@Injectable()
class LedgerActivities {
  @Activity()
  async chargeOrder({ orderId, items }: { orderId: string; items: number }): Promise<string> {
    return `charged ${orderId} for ${items} items`;
  }
}

Given('a module with a ledger activity provider and a worker for the order workflows', { timeout: 60_000 }, async function (this: ScenarioContext) {
  const moduleRef = await Test.createTestingModule({
    imports: [TemporalModule.forRoot({ config: temporalConfig() })],
    providers: [LedgerActivities],
  }).compile();
  await moduleRef.init();
  this.onCleanup(() => moduleRef.close());
  const queue = unique(this, 'decorated');
  await moduleRef.get(TemporalWorkerManager).startWorker(queue, { workflowsPath: decoratedWorkflowsPath });
  this.store('temporal_adapter', moduleRef.get(TemporalAdapter));
  this.store('temporal_queue', queue);
});

When('I run the OrderWorkflow for order {string} with items {string}', async function (this: ScenarioContext, orderId: string, items: string) {
  const adapter = adapterOf(this);
  const handle = await adapter.startWorkflow(OrderWorkflow, { orderId }, { taskQueue: queueOf(this), workflowId: unique(this, orderId) });
  for (const item of items.split(', ')) await adapter.signalWorkflow(handle.workflowId, 'addItem', item);
  await adapter.signalWorkflow(handle.workflowId, 'confirm');
  this.store('temporal_result', await handle.result());
});

When('a transactional activity is run on the {string} database with withTransactionRunner', async function (this: ScenarioContext, database: string) {
  const used: string[] = [];
  const runner = (name: string): TransactionRunner => ({
    run: (operation) => {
      used.push(name);
      return operation();
    },
  });
  class Total extends TransactionalActivity<number, number> {
    protected override logActivityEvent(): void {}

    protected doExecute(input: number): Promise<number> {
      return Promise.resolve(input);
    }
  }
  await new Total(runner('default')).withTransactionRunner(runner(database)).executeInTransaction(1);
  this.store('temporal_transactions', used);
});

Then('only the {string} runner should have been used', function (this: ScenarioContext, database: string) {
  assert.deepEqual(this.require('temporal_transactions'), [database]);
});

Given(
  'a worker is started for task queue {string} with a bundle built with an execution timeout of {int} seconds',
  { timeout: 60_000 },
  async function (this: ScenarioContext, queue: string, seconds: number) {
    const config = temporalConfig();
    config.WORKFLOW.EXECUTION_TIMEOUT = seconds;
    const workflowBundle = await bundleWorkflowCode({ workflowsPath: defaultsWorkflowsPath, ...workflowBundlerOptions(config) });
    createManager(this);
    await managerOf(this).startWorker(queue, { workflowBundle, activities: {} });
    this.store('temporal_queue', queue);
  },
);

Then('the workflow result should be the number {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(this.require('temporal_result'), expected);
});
