---
title: Scheduler
description: Run scheduled jobs with @nestjs/schedule, and use a Redis lock so that only one replica runs each job.
---

# Scheduler

ArchiNest has no scheduler package, config section or decorator of its own. Use
[`@nestjs/schedule`](https://docs.nestjs.com/techniques/task-scheduling) and combine it with ArchiNest parts. Every
replica of a service runs its own timers, so a job needs a distributed lock to run only once.

## Installation

```bash
npm install @nestjs/schedule @archinest/redis @archinest/core @nestjs/common @nestjs/core reflect-metadata rxjs
```

| Need | Use |
| --- | --- |
| Timers in the process | `@Cron`, `@Interval` and `@Timeout` |
| One replica per run | `DistributedLock` or `@WithLock` from `@archinest/redis` |
| Retries inside a job | `@Retry` from `@archinest/core`, see [Decorators](helpers/decorators.md) |
| Durable schedules | The [Temporal adapter](adapters/temporal.md) |

## Module wiring

```ts title="src/logics/session/session-cleanup.logic.ts"
import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DistributedLock } from '@archinest/redis';

@Injectable()
export class SessionCleanupLogic {
  private readonly logger = new Logger(SessionCleanupLogic.name);

  constructor(private readonly lock: DistributedLock) {}

  @Cron(CronExpression.EVERY_5_MINUTES, { waitForCompletion: true })
  async run(): Promise<boolean> {
    const handle = await this.lock.tryAcquire('session-cleanup', { ttlMs: 240_000 });
    if (handle === null) return false;
    this.logger.log('Cleaning expired sessions');
    return true;
  }
}
```

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { RedisConfigSection } from '@archinest/core';
import { RedisModule } from '@archinest/redis';
import { SessionCleanupLogic } from './logics/session/session-cleanup.logic.js';

@Module({
  imports: [ScheduleModule.forRoot(), RedisModule.forRoot({ config: new RedisConfigSection() })],
  providers: [SessionCleanupLogic],
})
export class AppModule {}
```

In a service, pass `config.REDIS` from your configuration. `waitForCompletion` skips a tick while the previous run of
this process is still going, and lets shutdown wait for it.

## One run per tick

The job above takes the lock and does not release it. The lease expires shortly before the next tick, so a replica
whose timer fires a little late finds the lock taken and skips. Keep the lease shorter than the interval. If it is
released as soon as a short job ends, a late replica runs the job a second time.

This example runs two application instances against one in-memory Redis.

```ts title="src/two-replicas.ts"
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { RedisMock, RedisModule } from '@archinest/redis';
import { SessionCleanupLogic } from './logics/session/session-cleanup.logic.js';

const redis = new RedisMock();
const startReplica = () =>
  Test.createTestingModule({
    imports: [RedisModule.forTesting({ mock: redis })],
    providers: [SessionCleanupLogic],
  }).compile();

const first = await startReplica();
const second = await startReplica();

console.log(await first.get(SessionCleanupLogic).run());
console.log(await second.get(SessionCleanupLogic).run());

redis.advanceTime(300_000);
console.log(await second.get(SessionCleanupLogic).run());

await first.close();
await second.close();
```

```text title="Output"
true
false
true
```

## Preventing overlap with @WithLock

`@WithLock` holds the lock while the method runs and then releases it. Use it when two runs must not overlap and a
repeated run is harmless, such as a job that drains a queue.

```ts
import { Injectable } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { WithLock } from '@archinest/redis';

@Injectable()
export class OutboxLogic {
  @Interval(10_000)
  @WithLock({ key: 'outbox-relay', ttlMs: 60_000 })
  async relay(): Promise<void> {
    await Promise.resolve();
  }
}
```

A replica that finds the lock taken gets `ResourceLockedError`, which `@nestjs/schedule` logs as an error. Use
`tryAcquire` when skipping is normal and should stay quiet.

The lease does not renew itself. Choose a `ttlMs` longer than the longest run, or take the handle and call
`extend()` between batches. Keep the work idempotent, because a paused process can outlive its lease.

## Job errors

`@nestjs/schedule` catches and logs errors from a job, and the schedule continues. Nothing else reports them, so log
the context you need and raise an alert from your logs or metrics. A job runs outside an HTTP or gRPC request, so it
has no exception filter.

## Durable schedules with Temporal

Timers in a process forget a run that was due while the service was down. A Temporal schedule is stored by the server,
starts a workflow on a worker, and by default skips a run while the previous one is active.

```ts
import { Injectable } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { TemporalPort } from '@archinest/temporal';

@Injectable()
export class ReportScheduleLogic implements OnApplicationBootstrap {
  constructor(private readonly temporal: TemporalPort) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.temporal.createSchedule(
      'daily-report',
      'dailyReportWorkflow',
      { calendars: [{ hour: 2 }] },
      'reports',
    );
  }
}
```

`createSchedule` throws `AlreadyExistsError` when the id already exists, so create schedules in a deployment step, or
catch that error. See the [Temporal tutorial](adapters/temporal.md).

## Testing

Call the job method directly, as above, with `RedisModule.forTesting()`. A test then needs no timers. Leave
`ScheduleModule` out of the testing module.

## See also

- [Redis](adapters/redis.md#distributed-lock)
- [Temporal](adapters/temporal.md)
- [Health checks and shutdown](health_checks.md)
- [Observability](observability.md)
