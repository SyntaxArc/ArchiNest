<!-- Generated from docs/tutorials/adapters/temporal.md by "npm run docs:readmes". Edit that page instead. -->

# @archinest/temporal

`@archinest/temporal` wraps the Temporal TypeScript SDK. `TemporalPort` is the client side, `WorkerPort` runs
workers, and base classes for activities and workflows connect them to your logic.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/temporal/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/temporal/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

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

See [`TemporalConfigSection`](https://syntaxarc.github.io/ArchiNest/api_reference/configs/#core.TemporalConfigSection) for TLS, worker and
connection settings.

## Module wiring

Import `ConfigModule` once and `TemporalModule` reads the `TEMPORAL` section from it. The module is global and
provides `TemporalPort` and `WorkerPort`. The client connects on first use.

`src/app.module.ts`

```ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@archinest/core';
import { TemporalModule } from '@archinest/temporal';

@Module({ imports: [ConfigModule.forRoot(), TemporalModule] })
export class AppModule {}
```

Use `forRoot` or `forRootAsync` for `dataConverter`, `interceptors`, `otel`, `tracing`, or a `config` section other
than the global one. When `OTEL__IS_ENABLED=true`, the workflow and activity tracing of
[Observability](https://syntaxarc.github.io/ArchiNest/tutorials/observability/) is on without further options.

## A worker from start to finish

This example charges an order after the customer confirms it: an activity that uses an injected service, a workflow
with a signal, a query and an update, a worker, and the code that drives them.

### Activities

Mark a method of any provider with `@Activity()`. The worker manager collects the marked methods from the Nest
container and registers them bound to their instance, so constructor injection works. The activity name is the method
name unless you pass `name`.

`src/activities/payment.activities.ts`

```ts
import { Injectable } from '@nestjs/common';
import { Activity } from '@archinest/temporal';

@Injectable()
export class PaymentGateway {
  charge(orderId: string, items: number): string {
    return `charged ${orderId} for ${items} items`;
  }
}

@Injectable()
export class PaymentActivities {
  constructor(private readonly gateway: PaymentGateway) {}

  @Activity()
  async chargeOrder({ orderId, items }: { orderId: string; items: number }): Promise<string> {
    return this.gateway.charge(orderId, items);
  }
}
```

A provider must have the default scope; a request scoped one is rejected. Two activities with the same name are an
error.

### Workflows

A workflow is a class marked with `@Workflow()` in a module that the worker bundles. Export the class itself. It
needs a `@WorkflowRun()` method, and may have `@WorkflowSignal`, `@WorkflowQuery` and `@WorkflowUpdate` methods. Each
run gets a new instance, so keep its state in fields. Import everything from `@archinest/temporal/workflow` and
`@temporalio/workflow`, which are safe inside the workflow sandbox.

`src/workflows/order.workflow.ts`

```ts
import { BaseWorkflow, Workflow, WorkflowQuery, WorkflowRun, WorkflowSignal, WorkflowUpdate } from '@archinest/temporal/workflow';
import { condition } from '@temporalio/workflow';

@Workflow()
export class OrderWorkflow extends BaseWorkflow<{ orderId: string }, string> {
  private readonly items: string[] = [];
  private confirmed = false;

  @WorkflowRun()
  async run({ orderId }: { orderId: string }): Promise<string> {
    await condition(() => this.confirmed);
    return this.executeActivityWithRetry<string>('chargeOrder', { orderId, items: this.items.length });
  }

  @WorkflowSignal()
  addItem(item: string): void {
    this.items.push(item);
  }

  @WorkflowSignal('confirm')
  confirmOrder(): void {
    this.confirmed = true;
  }

  @WorkflowQuery()
  itemCount(): number {
    return this.items.length;
  }

  @WorkflowUpdate()
  replaceItems(items: string[]): number {
    this.items.splice(0, this.items.length, ...items);
    return this.items.length;
  }
}
```

The workflow type is the class name. With `@Workflow({ name: 'order.create' })` the class must also be exported under
that name, `export { OrderWorkflow as 'order.create' }`, because Temporal finds workflows by export name. Update
validators are not supported: define such an update with `setHandler` in a workflow function.

> **Warning**
>
> Workflow code has to be deterministic. Do input and output in activities.

### The worker

`src/workers/order.worker.ts`

```ts
import { fileURLToPath } from 'node:url';
import { Injectable, Module } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { ConfigModule } from '@archinest/core';
import { TemporalModule, WorkerPort } from '@archinest/temporal';
import { PaymentActivities, PaymentGateway } from '../activities/payment.activities.js';

@Injectable()
export class OrderWorker implements OnApplicationBootstrap {
  constructor(private readonly workers: WorkerPort) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.workers.startWorker('orders', {
      workflowsPath: fileURLToPath(new URL('../workflows/order.workflow.js', import.meta.url)),
    });
  }
}

@Module({
  imports: [ConfigModule.forRoot(), TemporalModule],
  providers: [PaymentGateway, PaymentActivities, OrderWorker],
})
export class WorkerModule {}
```

`src/worker.ts`

```ts
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './workers/order.worker.js';

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();
}
```

Every worker registers all activities found in the container. `startWorker` also takes an `activities` option for
activities that are not providers. Workers stop when the module is destroyed, so enable shutdown hooks.

### Start and control the workflow

The port takes the workflow class or its name.

`src/logics/order/order-workflow.logic.ts`

```ts
import { Injectable } from '@nestjs/common';
import { TemporalPort } from '@archinest/temporal';
import { OrderWorkflow } from '../../workflows/order.workflow.js';

@Injectable()
export class OrderWorkflowLogic {
  constructor(private readonly temporal: TemporalPort) {}

  async place(orderId: string, items: string[]): Promise<string> {
    const handle = await this.temporal.startWorkflow(OrderWorkflow, { orderId }, {
      workflowId: `order-${orderId}`,
      taskQueue: 'orders',
    });
    for (const item of items) await this.temporal.signalWorkflow(handle.workflowId, 'addItem', item);
    console.log(await this.temporal.queryWorkflow<number>(handle.workflowId, 'itemCount'));
    await handle.executeUpdate<number, [string[]]>('replaceItems', { args: [items.slice(0, 1)] });
    await this.temporal.signalWorkflow(handle.workflowId, 'confirm');
    return (await handle.result()) as string;
  }

  cancel(orderId: string): Promise<void> {
    return this.temporal.cancelWorkflow(`order-${orderId}`);
  }
}
```

`startWorkflow` generates an id when you give none. `executeWorkflow` starts a workflow and waits for its result. The
port also has `terminateWorkflow`, `describeWorkflow` and `listWorkflows`.

## Activity classes

An activity can also be a class that extends `BaseActivity` or `LogicIntegratedActivity` and implements `doExecute`.
They add input hooks, caching and the rule for errors that are not retried. Set `method` to give the class a stable
name. Without it, the name is `execute` for the first activity class registered and `ClassName.execute` for the
others, so it depends on the registration order. Pass an instance in `activities`, or mark the class with
`@Activity()` and list it in the module providers.

`src/activities/reserve-stock.activity.ts`

```ts
import { Injectable } from '@nestjs/common';
import { Activity, LogicIntegratedActivity } from '@archinest/temporal';

@Injectable()
export class StockLogic {
  async reserve(orderId: string): Promise<string> {
    return `reserved ${orderId}`;
  }
}

@Activity()
@Injectable()
export class ReserveStockActivity extends LogicIntegratedActivity<string, string, StockLogic> {
  protected override readonly method = 'reserveStock';

  constructor(logic: StockLogic) {
    super(logic);
  }

  protected doExecute(orderId: string): Promise<string> {
    return this.executeWithLogic('reserve', orderId);
  }
}
```

A domain error with a 4xx status is not retried, except for transient ones such as 429, timeouts and database
deadlocks. Override `isNonRetryable` to change that.

`TransactionalActivity` also takes a `TransactionRunner` and runs the whole activity inside one transaction. Inject the
runner of a database by name with `getTransactionRunnerToken('reporting')`. `withTransactionRunner` returns a copy of
an activity that uses another runner.

## Functions as workflows

A plain exported function is a workflow too. This is the form of the TypeScript SDK, and `BaseWorkflow` works with
it.

`src/workflows/stock.workflow.ts`

```ts
import { BaseWorkflow } from '@archinest/temporal/workflow';

class StockWorkflow extends BaseWorkflow<string, string> {
  run(orderId: string): Promise<string> {
    return this.executeActivityWithRetry<string>('reserveStock', orderId, { startToCloseTimeout: 60 });
  }
}

export function stockWorkflow(orderId: string): Promise<string> {
  return new StockWorkflow().run(orderId);
}
```

With `workflowsPath`, the worker builds the workflow bundle and takes the activity defaults from the configuration.
A bundle built ahead of time needs them at build time:

`scripts/bundle-workflows.ts`

```ts
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { BaseConfig } from '@archinest/core';
import { workflowBundlerOptions } from '@archinest/temporal';
import { bundleWorkflowCode } from '@temporalio/worker';

export async function bundle(): Promise<void> {
  const { code } = await bundleWorkflowCode({
    workflowsPath: fileURLToPath(new URL('../src/workflows/order.workflow.js', import.meta.url)),
    ...workflowBundlerOptions(BaseConfig.load().TEMPORAL),
  });
  await writeFile('dist/workflows.bundle.js', code);
}
```

`startWorker` rejects a prebuilt bundle that was built without `workflowBundlerOptions`.

## Schedules

```ts
import { TemporalPort } from '@archinest/temporal';

export function scheduleNightly(temporal: TemporalPort): Promise<void> {
  return temporal.createSchedule('nightly-report', 'reportWorkflow', { calendars: [{ hour: 2 }] }, 'reports');
}
```

A new schedule skips a run while the previous one is active. `TemporalAdapter` also has `pauseSchedule`,
`unpauseSchedule`, `triggerSchedule`, `updateSchedule`, `describeSchedule` and `listSchedules`. For timers that do
not need a server, see [Scheduler](https://syntaxarc.github.io/ArchiNest/tutorials/scheduler/).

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

Override `TemporalPort` with a fake, or import `TemporalModule.forTesting({ port, workers })`, which provides only what
you pass. Keep the work of
an activity in logic classes and test those without Temporal.

`src/test-module.ts`

```ts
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

- [Scheduler](https://syntaxarc.github.io/ArchiNest/tutorials/scheduler/)
- [Observability](https://syntaxarc.github.io/ArchiNest/tutorials/observability/)
- [Temporal API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/temporal/#temporal.TemporalAdapter)

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
