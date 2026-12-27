---
title: Observability
description: Traces, metrics and structured logs with OpenTelemetry, tracing decorators, redaction and in-memory testing.
---

# Observability

`@archinest/observability` starts the OpenTelemetry SDK from the `OTEL` configuration section, logs JSON with trace and
request correlation, and adds decorators for spans and metrics. Every backend is reached through OTLP, so the same code
serves an OpenTelemetry collector, Jaeger, Grafana, Elastic APM and Sentry.

## Installation

```bash
npm install @archinest/observability @opentelemetry/api @nestjs/common @nestjs/core reflect-metadata rxjs
```

Optional peers: `pino-pretty` for readable local logs, `@opentelemetry/instrumentation-typeorm` and
`@prisma/instrumentation` for ORM spans.

## Configuration

`BaseConfig` already has the `OTEL` section. Telemetry is off until `OTEL__IS_ENABLED=true`.

```bash
export OTEL__IS_ENABLED=true
export OTEL__SERVICE_NAME=orders
export OTEL__OTLP_ENDPOINT=http://localhost:4317
export OTEL__TRACES_SAMPLE_RATIO=1
```

| Field | Default | Meaning |
| --- | --- | --- |
| `OTLP_ENDPOINT` | `http://localhost:4317` | Shared endpoint; `TRACES_ENDPOINT` and the others override it |
| `PROTOCOL` | `grpc` | `grpc`, `http/protobuf` or `http/json` |
| `OTLP_HEADERS` | empty | `key=value` pairs sent with every export; `TRACES_HEADERS` and the others replace them for one signal |
| `OTLP_CERTIFICATE`, `OTLP_CLIENT_CERTIFICATE`, `OTLP_CLIENT_KEY`, `OTLP_INSECURE` | empty | TLS files, also per signal |
| `OTLP_COMPRESSION` | `none` | `none` or `gzip` |
| `TIMEOUT` | `10` | Export timeout in seconds |
| `TRACES_ENABLED`, `METRICS_ENABLED`, `LOGS_ENABLED` | `true` | Switches for each signal |
| `TRACES_SAMPLER`, `TRACES_SAMPLE_RATIO` | `parentbased_traceidratio`, `0.1` | Sampling |
| `METRICS_EXPORTER` | `otlp` | `otlp`, `pull` (scrape endpoint) or `pushgateway` |
| `LOGS_EXPORTER` | `console` | `console` writes to the console only, `otlp` also exports |
| `PROPAGATORS` | `tracecontext,baggage` | Also `b3`, `b3multi` and `none` |
| `RESOURCE_ATTRIBUTES`, `RESOURCE_DETECTORS` | empty, `service_instance,host,os` | Extra resource attributes and what is detected; add `process` for the process |
| `SPAN_BATCH_*`, `LOG_BATCH_*` | SDK values | Batch processor queue, batch, delay and timeout |
| `SPAN_ATTRIBUTE_COUNT_LIMIT` and the other limits | unset | Span attribute, event and link limits |
| `METRICS_CARDINALITY_LIMIT` | unset | Largest number of series for one instrument |
| `SYSTEM_METRICS_ENABLED` | `true` | Process and host CPU and memory metrics |
| `EXCLUDED_URLS` | `/health` | Paths left out of HTTP tracing |
| `REDACT_FIELDS`, `REDACT_CENSOR` | credential names, `***` | Redaction of logs and captured arguments |
| `SENTRY_DSN`, `APM_SERVER_URL` | empty | Sentry or Elastic APM intake over OTLP |

With an HTTP protocol, `/v1/traces`, `/v1/metrics` and `/v1/logs` are appended to the shared endpoint. The full list is
in [`OtelConfigSection`](../api_reference/configs.md#core.OtelConfigSection). An unreachable collector does not stop the
application: the batch is dropped. At shutdown the last batch is tried once within `TIMEOUT`, and a batch that cannot
be delivered is reported with a warning.

Every signal carries the same resource: the service name, version, environment and instance ID, `telemetry.sdk.*` and
what the detectors found. A value from `RESOURCE_ATTRIBUTES` wins over a detected one, and `SERVICE_NAME`,
`SERVICE_VERSION`, `SERVICE_INSTANCE_ID` and `ENVIRONMENT` win over both.

### Standard OTEL variables

The `OTEL_*` variables of the OpenTelemetry specification are ignored unless `OTEL__USE_STANDARD_ENV=true`. The
exporters do not read them by themselves either, so what is sent is what the `OTEL` section says. With the switch on:

- A variable fills its setting only when the setting was not set through `OTEL__...`, a `.env` file, a secret or code.
- A value that cannot be used is skipped with a warning, and the other variables still apply.
- `OTEL_EXPORTER_OTLP_TIMEOUT` is in milliseconds, while `OTEL__TIMEOUT` is in seconds.
- Header names are lower-cased and header values are URL-decoded.
- `OTEL_TRACES_SAMPLER_ARG` is read only together with a ratio sampler in `OTEL_TRACES_SAMPLER`.
- `OTEL_SDK_DISABLED=true` turns telemetry off.

| Variable | Setting |
| --- | --- |
| `OTEL_SERVICE_NAME` | `SERVICE_NAME` |
| `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` and the other signals | `OTLP_ENDPOINT`, `TRACES_ENDPOINT` and the others |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `PROTOCOL` |
| `OTEL_EXPORTER_OTLP_HEADERS`, `OTEL_EXPORTER_OTLP_TRACES_HEADERS` and the other signals | `OTLP_HEADERS`, `TRACES_HEADERS` and the others |
| `OTEL_EXPORTER_OTLP_TIMEOUT`, `OTEL_EXPORTER_OTLP_COMPRESSION` | `TIMEOUT`, `OTLP_COMPRESSION` |
| `OTEL_EXPORTER_OTLP_CERTIFICATE`, `..._CLIENT_CERTIFICATE`, `..._CLIENT_KEY`, `..._INSECURE`, also per signal | The TLS settings |
| `OTEL_TRACES_SAMPLER`, `OTEL_TRACES_SAMPLER_ARG` | `TRACES_SAMPLER`, `TRACES_SAMPLE_RATIO` |
| `OTEL_PROPAGATORS` | `PROPAGATORS` |
| `OTEL_BSP_*`, `OTEL_BLRP_*` | `SPAN_BATCH_*`, `LOG_BATCH_*` |
| `OTEL_METRIC_EXPORT_INTERVAL` | `METRIC_EXPORT_INTERVAL_MS` |
| `OTEL_ATTRIBUTE_COUNT_LIMIT`, `OTEL_ATTRIBUTE_VALUE_LENGTH_LIMIT`, `OTEL_SPAN_*_LIMIT` | The limits of the same name |
| `OTEL_SDK_DISABLED` | `IS_ENABLED` |

`OTEL_RESOURCE_ATTRIBUTES` and `OTEL_SERVICE_NAME` describe the resource and are read with or without the switch. A
setting of the `OTEL` section and `APP_NAME` win over them.

## Initialization order

Instrumentation patches a library when it is loaded, so the SDK has to start first. Preload it:

```bash
node --import @archinest/observability/register dist/main.js
```

or make it the first import of the entry file, which works for CommonJS libraries such as Express, `pg` and `ioredis`:

```ts
import '@archinest/observability/register';
import 'reflect-metadata';
```

`register` loads a `BaseConfig` the way the application does: environment variables, `.env`, secrets, `package.json` and
Vault. It does not see values that your own configuration class sets, so set telemetry through one of those sources. If
the SDK was not started early, the module starts it and logs a warning, and libraries loaded before that are not
instrumented.

A start that fails, for example on an endpoint that cannot be parsed or a certificate file that is missing, is logged.
The application runs without telemetry and the start is tried again every 30 seconds.

## Module wiring

Import `ConfigModule` once and `ObservabilityModule` reads `OTEL`, `LOGGING` and `APP_NAME` from it.

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { ConfigModule } from '@archinest/core';
import { ObservabilityModule } from '@archinest/observability';

@Module({ imports: [ConfigModule.forRoot(), ObservabilityModule] })
export class AppModule {}
```

The module is global. It provides `StructuredLogger`, `Metrics` and `RequestContext`, and registers interceptors that
trace every handler and measure HTTP requests. It also registers `nestjs-cls`, and shares the request context with a
database module of ArchiNest, which registers it too. `forRoot` and `forRootAsync` take `registerCls: false` for an
application that registers `nestjs-cls` with options of its own, and `config` and `logging` sections other than the
global ones.

[`AppUtils.createHttpApp`](../api_reference/helpers/utils.md#core.AppUtils) and
[`createGrpcApp`](../api_reference/grpc.md#grpc.createGrpcApp) write Nest's own messages through this logger, from the
first line of the start, and `AppUtils.listen` enables the shutdown hooks so the last batch is flushed. The entry file
needs no logger code:

```ts title="src/main.ts"
import '@archinest/observability/register';
import 'reflect-metadata';
import { AppUtils } from '@archinest/core';
import { AppModule } from './app.module.js';

const app = await AppUtils.createHttpApp(AppModule);
await AppUtils.listen(app);
```

An application that you create with `NestFactory` installs the logger itself:

```ts title="src/bootstrap.ts"
import { NestFactory } from '@nestjs/core';
import { StructuredLogger } from '@archinest/observability';
import { AppModule } from './app.module.js';

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(StructuredLogger));
  app.enableShutdownHooks();
  await app.listen(3000);
}
```

### Express, Fastify and plain Node

The module behaves the same on Express and on Fastify: the server span is named after the route, such as
`GET /orders/:id`, the HTTP metrics carry the route and the status that the client received, and log lines carry the
trace. `AppUtils.createHttpApp` creates an Express application, so create a Fastify application with `NestFactory`:

```ts title="src/fastify.ts"
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ApplicationExceptionFilter } from '@archinest/core';
import { StructuredLogger } from '@archinest/observability';
import { AppModule } from './app.module.js';

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), { bufferLogs: true });
  app.useLogger(app.get(StructuredLogger));
  app.useGlobalFilters(new ApplicationExceptionFilter(app.get(HttpAdapterHost)));
  app.enableShutdownHooks();
  await app.listen(3000, '0.0.0.0');
}
```

Nothing here needs an HTTP server. A worker that uses `NestFactory.createApplicationContext` gets the same logger,
decorators and metrics, and a process without Nest calls `startObservability` and `shutdownObservability` itself and
uses `traceSpan`, `measureDuration`, `countCalls` and `createStructuredLogger`.

## Tracing decorators

Handlers are traced already. Use decorators for the work below them.

```ts title="src/logics/payment/payment.logic.ts"
import { Injectable } from '@nestjs/common';
import { CountCalls, MeasureDuration, TraceSpan, TraceRoot } from '@archinest/observability';

@Injectable()
export class PaymentLogic {
  @CountCalls()
  @MeasureDuration({ attributes: { layer: 'logic' } })
  @TraceSpan({ captureArgs: ['orderId', 'cardToken'] })
  async charge(orderId: string, cardToken: string): Promise<string> {
    return `${orderId}:${cardToken.length}`;
  }

  @TraceRoot({ name: 'payments.reconcile' })
  async reconcile(): Promise<void> {}
}
```

- `@TraceSpan` creates a span named `Class.method`. `captureArgs` records parameters as `code.function.arg.<name>` and
  redacts them by name. Place it directly above the method, so it can read the parameter names.
- `@TraceRoot` starts a new trace with a link to the caller, for scheduled or background work.
- `@TraceClass()` traces every method of a class.

Each decorator has a function form for code that is not a method, with the same options:

```ts title="src/logics/payment/fees.ts"
import { countCalls, measureDuration, traceSpan } from '@archinest/observability';

function fee(amount: number): number {
  return amount * 0.02;
}

export const tracedFee = traceSpan(countCalls(measureDuration(fee, { unit: 'ms' })), { captureArgs: [0] });
```

`@TraceClass({ exclude: ['format'] })` leaves the named methods alone. It also traces static methods.

A domain error or `HttpException` below status 500 is recorded on the span but does not mark it as failed. Other errors
set the status to `ERROR`.

## Metrics

`@CountCalls` and `@MeasureDuration` name their instruments `class.method.calls` and `class.method.duration`, in lower
case, with a `status` attribute: `ok`, `error` or `cancelled` for an `AbortError`. A domain error or `HttpException`
below status 500 counts as `ok`; the other failures also carry `error.type`. Durations are in seconds unless the
options say `unit: 'ms'`, and use `METRICS_DURATION_BUCKETS_S` unless they give `buckets`. For your own instruments
inject `Metrics`:

```ts title="src/logics/order/order.logic.ts"
import { Injectable } from '@nestjs/common';
import { Metrics } from '@archinest/observability';

@Injectable()
export class OrderLogic {
  constructor(private readonly metrics: Metrics) {}

  async place(channel: string): Promise<void> {
    this.metrics.counter('orders.created').add(1, { channel });
    await this.metrics.histogram('orders.pricing.duration', { unit: 's' }).measure(async () => {});
  }
}
```

HTTP requests are recorded as `app.http.server.request.duration` and `app.http.server.active_requests`. The duration
carries the route template and the status that the client received, and `error.type` for a status of 500 and above.
Keep attribute values few: an identifier as an attribute creates one series for each value.

### Process and host metrics

With metrics on, `process.cpu.time`, `process.cpu.utilization`, `process.memory.usage`, `process.uptime`,
`system.cpu.time` and `system.memory.usage` are exported. Set `OTEL__SYSTEM_METRICS_ENABLED=false` to leave them out.

### Pushgateway

A process that ends before a scrape or an export interval can push its metrics.

```bash
export OTEL__METRICS_EXPORTER=pushgateway
export OTEL__PUSHGATEWAY__URL=http://localhost:9091
export OTEL__PUSHGATEWAY__JOB=nightly-report
```

The `instance` label defaults to `POD_NAME`, then `HOSTNAME`, then the host name, so replicas do not overwrite each
other. Set `OTEL__PUSHGATEWAY__GROUPING_KEY` when several processes share a host. The group is deleted at shutdown unless
`OTEL__PUSHGATEWAY__DELETE_ON_SHUTDOWN=false`, which a batch job needs if Prometheus must still read the result.

## Structured logs

`StructuredLogger` writes one JSON object per line with `level`, `time`, `message`, `context`, `service`, `version` and
`environment`. Inside a request it adds `request_id`, and inside a span `trace_id` and `span_id`. `LOGGING__LEVEL` and
`LOGGING__JSON` control it. Human readable output needs `LOGGING__JSON=false` and `pino-pretty`. JSON lines up to
`info` go to stdout, and `warn` and above go to stderr.

The request ID comes from the `x-request-id` header, or is generated, and is returned in the response. An
authentication guard can call `RequestContext.setActor` to add `actor_id` to later log lines.

## Redaction

A key that contains one of `REDACT_FIELDS` has its value replaced at any depth, in plain objects, class instances, maps
and sets. Case, `_` and `-` are ignored, so `private_key` also matches `privateKey` and `PRIVATE-KEY`. The logger,
captured arguments and exported logs all use it. Matching by substring is broad, so `token` also hides `tokens_used`. Free text
in a message is not inspected, so never build a message from a secret.

```ts
import { redactSensitive, redactUrl } from '@archinest/observability';

console.log(JSON.stringify(redactSensitive({ user: 'ada', password: 'x', nested: { apiKey: 'y' } })));
console.log(redactUrl('https://example.com/callback?code=1&access_token=2'));
```

```text title="Output"
{"user":"ada","password":"***","nested":{"apiKey":"***"}}
https://example.com/callback?code=1&access_token=***
```

## Testing with in-memory telemetry

`InMemoryTelemetry` starts the real SDK with exporters that keep spans, metrics and log records in memory, and no
auto-instrumentation.

```ts title="test/telemetry.ts"
import 'reflect-metadata';
import { InMemoryTelemetry } from '@archinest/observability/testing';
import { createStructuredLogger } from '@archinest/observability';
import { PaymentLogic } from '../src/logics/payment/payment.logic.js';

const telemetry = new InMemoryTelemetry({ SERVICE_NAME: 'orders' });
telemetry.start();

await new PaymentLogic().charge('order-7', 'tok_123');

const span = telemetry.spanNamed('PaymentLogic.charge');
console.log(span?.attributes['code.function.arg.orderId'], span?.attributes['code.function.arg.cardToken']);
console.log((await telemetry.metric('paymentlogic.charge.calls'))?.dataPoints[0]?.value);

const logger = createStructuredLogger({ destination: { write: (line: string) => {
  const { level, message, password } = JSON.parse(line) as Record<string, unknown>;
  console.log(level, message, password);
} } });
logger.log({ message: 'payment accepted', password: 'x' });

await telemetry.stop();
```

```text title="Output"
order-7 ***
1
info payment accepted ***
```

OpenTelemetry's providers are global to the process, so call `stop()` after each test and do not run two instances at
once.

## Limits

- The `nestjs` instrumentation is off by default, because the tracing interceptor already creates the handler span.
- The attribute, event and link limits apply to spans, not to log records.
- `AppUtils.createHttpApp` creates Express applications only.
- Sentry receives traces and logs only. It has no OTLP metrics intake, and error capture needs the Sentry SDK.

## See also

- [Observability API](../api_reference/observability.md)
- [Health Checks and Shutdown](health_checks.md)
- [Operating a User Service](production.md)
