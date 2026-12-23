---
title: Temporal
description: Start workflows, run workers, write activities and manage schedules with the ArchiNest Temporal adapters.
---

# Temporal

`@archinest/temporal` wraps the Temporal TypeScript SDK. `TemporalPort` is the client side, `WorkerPort` runs
workers, and base classes for activities and workflows connect them to your logic.

## Installation

```bash
npm install @archinest/temporal @archinest/core @nestjs/common @nestjs/core @opentelemetry/api@~1.10.0 reflect-metadata rxjs
```

## Configuration

The `TEMPORAL` section reads `TEMPORAL__*` variables. Timeouts are in seconds.

```bash
TEMPORAL__HOST=temporal.example.com
TEMPORAL__NAMESPACE=orders
TEMPORAL__TASK_QUEUE=orders
TEMPORAL__TLS__IS_ENABLED=true
```

| Field | Default | Meaning |
| --- | --- | --- |
| `HOST`, `PORT`, `NAMESPACE` | `localhost`, `7233`, `default` | Server |
| `TASK_QUEUE` | `task-queue` | Default queue of `startWorkflow` |
| `API_KEY` | empty | Temporal Cloud key |
| `LAZY_CONNECT` | `false` | Defer the connection to the first request |
| `WORKFLOW.RETRY_ENABLED` | `false` | Apply `RETRY` to started workflows |
| `ACTIVITY.START_TO_CLOSE_TIMEOUT` | `30` | Default for activities called from `BaseWorkflow` |
| `RETRY.MAXIMUM_ATTEMPTS` | `3` | Default activity attempts |
| `WORKER.GRACEFUL_SHUTDOWN_SECONDS` | `30` | Time to finish activities at shutdown |

See [`TemporalConfigSection`](../../api_reference/configs.md#core.TemporalConfigSection) for TLS, worker and
connection settings.

## Module wiring

`TemporalModule` provides `TemporalPort` and `WorkerPort`. The client connects on first use.

```ts title="src/temporal-setup.ts"
import { TemporalConfigSection } from '@archinest/core';
import { TemporalModule } from '@archinest/temporal';

export const temporalModule = TemporalModule.forRoot({ config: new TemporalConfigSection() });
```

In a service, pass `config.TEMPORAL`. The options also take `dataConverter`, `interceptors`, `otel` and `tracing`,
see [Observability](../observability.md).

## Activities

An activity extends `BaseActivity` or `LogicIntegratedActivity` and implements `doExecute`. Set `method` to give it
a stable name. Without it, the name is `execute` for the first activity class registered and `ClassName.execute` for
the others, so it depends on the registration order.

```ts title="src/activities/reserve-stock.activity.ts"
import { LogicIntegratedActivity } from '@archinest/temporal';

export interface StockLogic {
  reserve(orderId: string): Promise<string>;
}

export class ReserveStockActivity extends LogicIntegratedActivity<string, string, StockLogic> {
  protected override readonly method = 'reserveStock';

  protected doExecute(orderId: string): Promise<string> {
    return this.executeWithLogic('reserve', orderId);
  }
}
```

A domain error with a 4xx status is not retried, except for transient ones such as 429, timeouts and database
deadlocks. Override `isNonRetryable` to change that. `AtomicActivity` also takes a transaction runner and runs the
whole activity inside it.

## Workflows

A Temporal workflow is an exported function. `BaseWorkflow` holds helpers for calling activities and child workflows.
Import it from `@archinest/temporal/workflow`, which is safe inside the workflow sandbox.

```ts title="src/workflows/order.workflow.ts"
import { BaseWorkflow } from '@archinest/temporal/workflow';

class OrderWorkflow extends BaseWorkflow<string, string> {
  run(orderId: string): Promise<string> {
    return this.executeActivityWithRetry<string>('reserveStock', orderId, { startToCloseTimeout: 60 });
  }
}

export function orderWorkflow(orderId: string): Promise<string> {
  return new OrderWorkflow().run(orderId);
}
```

!!! warning
    Workflow code has to be deterministic. Do input and output in activities.

With `workflowsPath`, the worker builds the workflow bundle and takes the activity defaults from the configuration.

## Run a worker

```ts title="src/workers/order.worker.ts"
import { fileURLToPath } from 'node:url';
import { Injectable } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { WorkerPort } from '@archinest/temporal';
import { ReserveStockActivity, type StockLogic } from '../activities/reserve-stock.activity.js';

const stock: StockLogic = { reserve: async (orderId) => `reserved ${orderId}` };

@Injectable()
export class OrderWorker implements OnApplicationBootstrap {
  constructor(private readonly workers: WorkerPort) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.workers.startWorker('orders', {
      workflowsPath: fileURLToPath(new URL('../workflows/order.workflow.js', import.meta.url)),
      activities: [new ReserveStockActivity(stock)],
    });
  }
}
```

In a real service, inject your logic instead of the literal. Workers stop when the module is destroyed, so enable
shutdown hooks.

## Start and control workflows

```ts title="src/logics/order/order-workflow.logic.ts"
import { Injectable } from '@nestjs/common';
import { TemporalPort } from '@archinest/temporal';

@Injectable()
export class OrderWorkflowLogic {
  constructor(private readonly temporal: TemporalPort) {}

  async place(orderId: string): Promise<void> {
    await this.temporal.startWorkflow('orderWorkflow', orderId, {
      workflowId: `order-${orderId}`,
      taskQueue: 'orders',
    });
  }

  result(orderId: string): Promise<string> {
    return this.temporal.executeWorkflow<string>('orderWorkflow', orderId, { taskQueue: 'orders' });
  }

  cancel(orderId: string): Promise<void> {
    return this.temporal.cancelWorkflow(`order-${orderId}`);
  }
}
```

`startWorkflow` generates an id when you give none. The port also has `signalWorkflow`, `queryWorkflow`,
`terminateWorkflow`, `describeWorkflow` and `listWorkflows`.

## Schedules

```ts
import { TemporalPort } from '@archinest/temporal';

export function scheduleNightly(temporal: TemporalPort): Promise<void> {
  return temporal.createSchedule('nightly-report', 'reportWorkflow', { calendars: [{ hour: 2 }] }, 'reports');
}
```

A new schedule skips a run while the previous one is active. `TemporalAdapter` also has `pauseSchedule`,
`unpauseSchedule`, `triggerSchedule`, `updateSchedule`, `describeSchedule` and `listSchedules`. For timers that do
not need a server, see [Scheduler](../scheduler.md).

## Error handling

| Failure | Error class |
| --- | --- |
| Workflow or schedule already exists | `AlreadyExistsError` |
| Workflow, schedule or namespace not found | `NotFoundError` |
| Server unavailable, deadline exceeded | `UnavailableError`, `DeadlineExceededError` |
| Client or worker cannot connect | `WorkerConnectionError` |
| Workers fail to stop | `WorkerShutdownError` |
| Other service errors | `TemporalError` |

The classes are in `@archinest/core`.

## Testing

Override `TemporalPort` with a fake, or pass one to `TemporalModule.forTesting({ port, workers })`. Keep the work of
an activity in logic classes and test those without Temporal.

```ts title="src/test-module.ts"
import { Test } from '@nestjs/testing';
import { TemporalPort } from '@archinest/temporal';
import { OrderWorkflowLogic } from './logics/order/order-workflow.logic.js';

export function buildTestModule(fake: Partial<TemporalPort>) {
  return Test.createTestingModule({
    providers: [OrderWorkflowLogic, { provide: TemporalPort, useValue: fake }],
  }).compile();
}
```

## See also

- [Scheduler](../scheduler.md)
- [Observability](../observability.md)
- [Temporal API reference](../../api_reference/adapters/temporal.md#temporal.TemporalAdapter)
