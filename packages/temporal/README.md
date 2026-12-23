# @archinest/temporal

Temporal client, worker manager and workflow helpers for [ArchiNest](https://github.com/SyntaxArc/ArchiNest).

## Install

```
npm install @archinest/core @archinest/temporal @nestjs/common @nestjs/core reflect-metadata rxjs @opentelemetry/api
```

Node 22 or later. The packages are ES modules.

## Usage

```ts
import { TemporalConfigSection } from '@archinest/core';
import { TemporalModule, TemporalPort } from '@archinest/temporal';
import { Injectable, Module } from '@nestjs/common';

@Injectable()
export class Greetings {
  constructor(private readonly temporal: TemporalPort) {}

  greet(name: string): Promise<string> {
    return this.temporal.executeWorkflow<string>('greetingWorkflow', name, { taskQueue: 'greetings' });
  }
}

@Module({ imports: [TemporalModule.forRoot({ config: new TemporalConfigSection() })], providers: [Greetings] })
export class AppModule {}
```

Workers are started through `WorkerPort`. Code that runs inside a workflow imports from `@archinest/temporal/workflow`. Settings are in `TemporalConfigSection` of `@archinest/core`, with environment names `TEMPORAL__FIELD`.

Documentation: https://github.com/SyntaxArc/ArchiNest
