import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import { Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TemporalConfigSection } from '@archinest/core';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { describe, expect, it } from 'vitest';
import { OrderWorkflow } from '../../../features/test_workflows/temporal_decorated_workflows.js';
import { Activity, TemporalAdapter, TemporalModule, TemporalWorkerManager } from '../src/index.js';

@Injectable()
class Gateway {
  readonly prefix = 'paid';
}

@Injectable()
class OrderActivities {
  constructor(private readonly gateway: Gateway) {}

  @Activity()
  async chargeOrder({ orderId, items }: { orderId: string; items: number }): Promise<string> {
    return `${this.gateway.prefix} ${orderId} ${items}`;
  }
}

describe('decorators end to end', () => {
  it('runs a decorated workflow with a decorated activity', async () => {
    const environment = await TestWorkflowEnvironment.createLocal();
    const [host, port] = environment.address.split(':');
    const config = Object.assign(new TemporalConfigSection(), { HOST: host, PORT: Number(port) });
    const moduleRef = await Test.createTestingModule({
      imports: [TemporalModule.forRoot({ config })],
      providers: [Gateway, OrderActivities],
    }).compile();
    await moduleRef.init();
    const manager = moduleRef.get(TemporalWorkerManager);
    const adapter = moduleRef.get(TemporalAdapter);
    const worker = await manager.startWorker('decorated', {
      workflowsPath: fileURLToPath(new URL('../../../features/test_workflows/temporal_decorated_workflows.ts', import.meta.url)),
    });
    expect(worker.activities).toEqual(['chargeOrder']);

    const handle = await adapter.startWorkflow(OrderWorkflow, { orderId: 'o1' }, { taskQueue: 'decorated' });
    await adapter.signalWorkflow(handle.workflowId, 'addItem', 'a');
    expect(await adapter.queryWorkflow(handle.workflowId, 'itemCount')).toBe(1);
    expect(await handle.executeUpdate('replaceItems', { args: [['x', 'y']] })).toBe(2);
    await adapter.signalWorkflow(handle.workflowId, 'confirm');

    await expect(handle.result()).resolves.toBe('paid o1 2');
    await expect(adapter.executeWorkflow('order.parent', 'o2', { taskQueue: 'decorated' })).resolves.toBe('child o2');

    await moduleRef.close();
    await environment.teardown();
  }, 120_000);
});
