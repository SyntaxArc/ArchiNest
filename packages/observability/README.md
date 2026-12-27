# @archinest/observability

OpenTelemetry traces, metrics and logs for NestJS applications. It gives you structured pino logging with trace and request correlation, tracing and metric decorators, health probes and redaction of sensitive fields. Every backend is reached through OTLP, so there is no vendor SDK: the same code serves an OpenTelemetry Collector, Jaeger, Grafana, Elastic APM and Sentry.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/observability/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/observability/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

## Installation

```bash
npm install @archinest/observability @opentelemetry/api @nestjs/common @nestjs/core reflect-metadata rxjs
```

`@opentelemetry/api` is a peer dependency so the application and the SDK share one copy. Optional peers: `pino-pretty` for readable local logs, `@opentelemetry/instrumentation-typeorm` and `@prisma/instrumentation` for ORM spans.

## Start the SDK

Instrumentation patches a library when it is loaded, so the SDK has to start first. Preload it:

```bash
node --import @archinest/observability/register dist/main.js
```

or make it the first import of the entry file, which works for CommonJS libraries such as Express, `pg` and `ioredis`:

```ts
import '@archinest/observability/register';
import 'reflect-metadata';
```

`register` installs the ESM instrumentation hook, loads a `BaseConfig` (environment variables, `.env`, secrets, `package.json`, Vault), starts the SDK when `OTEL__IS_ENABLED=true` and flushes on `beforeExit`. It does nothing while OpenTelemetry is disabled. It does not see values that your own configuration class sets. If your application keeps the telemetry settings somewhere else, call `startObservability(section)` yourself before the app is built.

If the SDK was not started early, the module starts it and logs a warning, and libraries loaded before that are not instrumented.

## Configuration

`BaseConfig` from `@archinest/core` already has the `OTEL` section (`OtelConfigSection`), so the application config declares nothing. Variables are `OTEL__FIELD`. Telemetry is off until `OTEL__IS_ENABLED=true`.

```bash
export OTEL__IS_ENABLED=true
export OTEL__SERVICE_NAME=orders
export OTEL__OTLP_ENDPOINT=http://localhost:4317
export OTEL__TRACES_SAMPLE_RATIO=1
```

| Field | Default | Meaning |
| --- | --- | --- |
| `IS_ENABLED` | `false` | Master switch |
| `SERVICE_NAME`, `ENVIRONMENT` | empty | Fall back to `APP_NAME` and `ENVIRONMENT`; a service without a name is `unknown_service` |
| `SERVICE_VERSION` | empty | `service.version` |
| `SERVICE_INSTANCE_ID` | empty | Explicit `service.instance.id` |
| `RESOURCE_ATTRIBUTES` | `{}` | `key=value` pairs, comma separated |
| `RESOURCE_DETECTORS` | `service_instance,host,os` | Also `process`. `env` is accepted and adds nothing, because the resource variables are always read |
| `OTLP_ENDPOINT` | `http://localhost:4317` | Shared endpoint |
| `TRACES_ENDPOINT`, `METRICS_ENDPOINT`, `LOGS_ENDPOINT` | empty | Per-signal endpoint, used as given |
| `PROTOCOL` | `grpc` | `grpc`, `http/protobuf` or `http/json` |
| `OTLP_HEADERS` | `{}` | `key=value` pairs sent with every export |
| `TRACES_HEADERS`, `METRICS_HEADERS`, `LOGS_HEADERS` | unset | Replace `OTLP_HEADERS` for one signal; `{}` sends no headers for it |
| `OTLP_CERTIFICATE`, `OTLP_CLIENT_CERTIFICATE`, `OTLP_CLIENT_KEY` | empty | TLS files, also as `TRACES_*`, `METRICS_*`, `LOGS_*`; the client pair goes together |
| `OTLP_INSECURE` | unset | `true` sends plaintext gRPC even to an `https://` address, `false` uses TLS; unset follows the URL scheme. Also per signal |
| `OTLP_COMPRESSION`, `TIMEOUT` | `none`, `10` | `none` or `gzip`, and the export timeout in seconds |
| `SPAN_BATCH_SCHEDULE_DELAY_MS`, `SPAN_BATCH_EXPORT_TIMEOUT_MS`, `SPAN_BATCH_MAX_QUEUE_SIZE`, `SPAN_BATCH_MAX_EXPORT_BATCH_SIZE` | `5000`, `30000`, `4096`, `512` | Span batch processor |
| `LOG_BATCH_*` | `1000`, `30000`, `4096`, `512` | The same for log records |
| `ATTRIBUTE_COUNT_LIMIT`, `ATTRIBUTE_VALUE_LENGTH_LIMIT`, `SPAN_ATTRIBUTE_*`, `SPAN_EVENT_COUNT_LIMIT`, `SPAN_LINK_COUNT_LIMIT` | unset | Span limits |
| `METRICS_CARDINALITY_LIMIT` | unset | Largest number of series for one instrument |
| `SYSTEM_METRICS_ENABLED` | `true` | Process and host CPU and memory metrics |
| `TRACES_ENABLED`, `METRICS_ENABLED`, `LOGS_ENABLED` | `true` | Per-signal switches |
| `TRACES_SAMPLER`, `TRACES_SAMPLE_RATIO` | `parentbased_traceidratio`, `0.1` | `always_on`, `always_off`, `traceidratio` and the `parentbased_*` variants |
| `PROPAGATORS` | `tracecontext,baggage` | Also `b3`, `b3multi`, `none` |
| `METRICS_EXPORTER` | `otlp` | `otlp`, `pull` (Prometheus scrape server) or `pushgateway` |
| `PUSHGATEWAY__URL`, `PUSHGATEWAY__JOB` | empty | Pushgateway address, required for `pushgateway`; the job defaults to the service name |
| `PUSHGATEWAY__INTERVAL_SECONDS`, `PUSHGATEWAY__TIMEOUT_SECONDS` | `60`, `10` | Push interval and request timeout |
| `PUSHGATEWAY__GROUPING_KEY` | `{}` | Extra `key=value` grouping labels; `instance` defaults to `POD_NAME`, then `HOSTNAME`, then the host name |
| `PUSHGATEWAY__DELETE_ON_SHUTDOWN` | `true` | Delete the group when the process shuts down |
| `METRIC_EXPORT_INTERVAL_MS` | `60000` | Periodic OTLP export interval |
| `METRICS_PULL_HOST`, `METRICS_PULL_PORT` | `0.0.0.0`, `8200` | Scrape server bind address, `/metrics` |
| `METRICS_DURATION_BUCKETS_S` | 5 ms to 10 s | Boundaries for histograms whose unit is `s` |
| `LOGS_EXPORTER`, `LOGS_LEVEL` | `console`, `info` | `console` keeps logs on the console only, `otlp` also exports them |
| `INSTRUMENTATIONS` | all but `nestjs` | `http`, `grpc`, `nestjs`, `pg`, `mysql2`, `ioredis`, `redis`, `undici`, `aws-sdk`, `cassandra-driver`, `kafka`, `typeorm`, `prisma` |
| `EXCLUDED_URLS` | `/health` | Regular expressions matched against the path, skipped by http instrumentation and by the interceptors |
| `APM_SERVER_URL`, `APM_SECRET_TOKEN`, `APM_API_KEY` | empty | Elastic APM server over OTLP |
| `SENTRY_DSN` | empty | Sentry OTLP intake derived from the DSN |
| `REDACT_FIELDS`, `REDACT_CENSOR` | credential names, `***` | Redaction of logs and captured arguments |
| `USE_STANDARD_ENV` | `false` | Let the standard `OTEL_*` variables fill the settings that were not set |

With an HTTP protocol, `/v1/traces`, `/v1/metrics` and `/v1/logs` are appended to the shared endpoint. A per-signal endpoint is used as given.

### Standard OTEL variables

The `OTEL_*` variables of the OpenTelemetry specification are ignored unless `OTEL__USE_STANDARD_ENV=true`. The exporters do not read them by themselves either, so what is sent is what the `OTEL` section says. With the switch on:

- A variable fills its setting only when the setting was not set through `OTEL__...`, a `.env` file, a secret or code.
- A value that cannot be used is skipped with a warning and the other variables still apply. Values that are valid alone but not together, such as a queue size below a batch size set in code, are all skipped.
- `OTEL_EXPORTER_OTLP_TIMEOUT` is in milliseconds, while `OTEL__TIMEOUT` is in seconds.
- Header names are lower-cased and header values are URL-decoded.
- `OTEL_TRACES_SAMPLER_ARG` is read only together with a ratio sampler in `OTEL_TRACES_SAMPLER`.
- `OTEL_SDK_DISABLED=true` turns telemetry off, even with `OTEL__IS_ENABLED=true`.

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
| `OTEL_BSP_SCHEDULE_DELAY`, `OTEL_BSP_EXPORT_TIMEOUT`, `OTEL_BSP_MAX_QUEUE_SIZE`, `OTEL_BSP_MAX_EXPORT_BATCH_SIZE` | `SPAN_BATCH_*` |
| `OTEL_BLRP_*` | `LOG_BATCH_*` |
| `OTEL_METRIC_EXPORT_INTERVAL` | `METRIC_EXPORT_INTERVAL_MS` |
| `OTEL_ATTRIBUTE_COUNT_LIMIT`, `OTEL_ATTRIBUTE_VALUE_LENGTH_LIMIT`, `OTEL_SPAN_*_LIMIT` | The limits of the same name |
| `OTEL_SDK_DISABLED` | `IS_ENABLED` |

`OTEL_RESOURCE_ATTRIBUTES` and `OTEL_SERVICE_NAME` describe the resource and are read with or without the switch. A setting of the `OTEL` section and `APP_NAME` win over them.

### Resource

Every signal carries the same resource. From the lowest to the highest precedence: `unknown_service` as the name, the detectors, `telemetry.sdk.*`, the two resource variables, `RESOURCE_ATTRIBUTES`, and the named settings `SERVICE_NAME`, `SERVICE_VERSION`, `SERVICE_INSTANCE_ID` and `ENVIRONMENT`. `service.instance.id` is a generated UUID unless it is set.

The `grpc` instrumentation opens a client and a server span per call and carries the trace context in the call metadata with the configured propagators. The spans are named `grpc.<package.Service>/<Method>`. Start the process with `node --import @archinest/observability/register`, so that `@grpc/grpc-js` is instrumented before it is loaded.

The database instrumentations emit only the stable `db.system.name`. Elastic APM Server 9.6 reads the older `db.system` to recognise a database span, so every span with `db.system.name` also gets `db.system`, with the older value where the two differ (`microsoft.sql_server` becomes `mssql`).

Validation runs when the config loads, so a bad ratio, protocol or URL fails at boot with every issue listed.

Unreachable collectors never break the app: exporters log through the OpenTelemetry diagnostics channel (`OTEL_LOG_LEVEL=debug`) and drop the batch. At shutdown the last batch is tried once within `TIMEOUT`. If it cannot be delivered, a warning is logged and the shutdown goes on.

## Module wiring

Import `ConfigModule` once and `ObservabilityModule` reads `OTEL`, `LOGGING` and `APP_NAME` from it.

```ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@archinest/core';
import { ObservabilityModule } from '@archinest/observability';

@Module({ imports: [ConfigModule.forRoot(), ObservabilityModule] })
export class AppModule {}
```

The module is global. It provides `StructuredLogger`, `Metrics`, `RequestContext`, `ObservabilityService` and `ObservabilityHealthIndicator`, and registers interceptors that trace every handler and measure HTTP requests. It also registers `nestjs-cls`, and shares the request context with an ArchiNest database module, which registers it too. `ObservabilityModule.forRoot` and `forRootAsync` take these options: `registerCls: false` if the app registers `nestjs-cls` with options of its own, `tracingInterceptor: false` or `httpMetricsInterceptor: false` to leave an interceptor out, and `config` or `logging` sections other than the global ones.

`AppUtils.createHttpApp` of `@archinest/core` and `createGrpcApp` of `@archinest/grpc` write Nest's own messages through this logger, and `AppUtils.listen` enables the shutdown hooks so the last batch is flushed. The entry file needs no logger code:

```ts
import '@archinest/observability/register';
import 'reflect-metadata';
import { AppUtils } from '@archinest/core';

const app = await AppUtils.createHttpApp(AppModule);
await AppUtils.listen(app);
```

An application that you create with `NestFactory` installs the logger itself:

```ts
import { NestFactory } from '@nestjs/core';
import { StructuredLogger } from '@archinest/observability';

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(StructuredLogger));
  app.enableShutdownHooks();
  await app.listen(3000);
}
```

The module behaves the same on Express and on Fastify: the server span is named `GET /orders/:id`, the HTTP metrics carry the route and the status that the client received, and logs carry the trace. `AppUtils.createHttpApp` creates an Express application, so a Fastify application is created with `NestFactory` and `FastifyAdapter` as above. Outside Nest, `startObservability`, the function forms of the decorators and `createStructuredLogger` work in any Node process.

## Backends

All of these are the same three settings: endpoint, protocol, headers.

Generic collector, Jaeger, Grafana Tempo or Alloy:

```bash
OTEL__IS_ENABLED=true
OTEL__SERVICE_NAME=orders
OTEL__OTLP_ENDPOINT=http://collector:4317
```

Jaeger accepts OTLP natively on 4317 and 4318. Tempo, Loki and Mimir are fed by an Alloy or Collector pipeline that receives OTLP, or directly through their OTLP endpoints, for example `OTEL__PROTOCOL=http/protobuf` with `OTEL__OTLP_ENDPOINT=https://otlp-gateway.example.com/otlp` and `OTEL__OTLP_HEADERS=Authorization=Basic <token>`. With an HTTP protocol the shared endpoint gets `/v1/traces`, `/v1/metrics` and `/v1/logs` appended.

Elastic APM server (8.x, native OTLP intake):

```bash
OTEL__APM_SERVER_URL=https://apm.example.com:8200
OTEL__APM_SECRET_TOKEN=change-me
```

The token is sent as `Authorization: Bearer ...`. `OTEL__APM_API_KEY` sends `Authorization: ApiKey ...` instead. The protocol stays whatever `OTEL__PROTOCOL` says; the APM server speaks both gRPC and HTTP on the same port.

Sentry:

```bash
OTEL__SENTRY_DSN=https://<key>@o123.ingest.sentry.io/456
```

Traces and logs go to `<origin>/api/456/integration/otlp/v1/{traces,logs}` as `http/protobuf` with `x-sentry-auth: sentry sentry_key=<key>`. Sentry has no OTLP metrics intake, so metrics are not exported unless `OTEL__METRICS_ENDPOINT` points somewhere. This is trace and log ingestion only; it does not install `@sentry/node`, so unhandled-exception capture and release tracking stay with the Sentry SDK if you need them.

Endpoint precedence per signal: per-signal endpoint, then Sentry (traces, logs), then APM server, then the shared endpoint. To fan out to several backends at once, send to a Collector and let it do the routing.

## Logging

`StructuredLogger` implements Nest's `LoggerService` on pino. Output is one JSON object per line with `level` (label), ISO `time`, `message`, `context`, base fields `service`, `version`, `environment`, and per-call fields:

- `trace_id`, `span_id`, `trace_flags` of the active span
- `request_id`, `actor_id`, `actor_type` and any `RequestContext.setAttribute` values
- `err` for errors with `type`, `message`, `stack`, own properties and the `cause` chain

`LOGGING__LEVEL` and `LOGGING__JSON` come from core's section. With `LOGGING__JSON=false` and `pino-pretty` installed the output is human readable; without it the logger stays on JSON. JSON lines up to `info` go to stdout, and `warn` and above go to stderr.

```ts
import type { StructuredLogger } from '@archinest/observability';

export function logExamples(logger: StructuredLogger): void {
  logger.log('order created', 'OrderLogic');
  logger.log({ message: 'order created', orderId: 7, password: 'change-me' });
  logger.error('payment failed', new Error('card declined'), 'PaymentLogic');
  logger.child({ tenant: 'acme' }).warn('slow tenant');
}
```

With `LOGS_EXPORTER=otlp` each record is also emitted as an OpenTelemetry log record with severity, body, attributes and trace context, honouring `LOGS_LEVEL`. Redaction happens before both outputs.

### Request context

A middleware of the module creates the context, takes `x-request-id` when it is well formed or generates a UUID, stores it as the CLS id and echoes it on the response. The `requestIdHeader` option changes the header name. An authentication guard calls `setActor`. From then on logs, the server span (`enduser.id`) and the handler span carry the actor.

```ts
import { Injectable } from '@nestjs/common';
import { RequestContext } from '@archinest/observability';

@Injectable()
export class ActorRecorder {
  constructor(private readonly context: RequestContext) {}

  record(userId: string, roles: string[]): string | undefined {
    this.context.setActor({ id: userId, type: 'user', roles });
    return this.context.requestId;
  }
}
```

## Tracing

`TracingInterceptor` is registered globally. It starts a span named `Controller.handler` around every handler (any transport), records errors, and enriches the server span created by the http instrumentation with `request.id`, `enduser.id` and `http.route`, also when another instrumentation has opened a span in between. Use decorators for the work below the handlers.

`src/logics/payment/payment.logic.ts`

```ts
import { Injectable } from '@nestjs/common';
import { CountCalls, MeasureDuration, TraceSpan, TraceClass, TraceRoot } from '@archinest/observability';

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

@TraceClass()
export class PricingLogic {
  total(prices: number[]): number {
    return prices.reduce((sum, price) => sum + price, 0);
  }
}
```

- `@TraceSpan` creates a span named `Class.method`. Its options are `name`, `kind`, `attributes`, `captureArgs` (parameter names or indexes, recorded as `code.function.arg.<name>` and redacted by key) and `redact`. Place it directly above the method, so it can read the parameter names.
- `@TraceRoot` starts a new trace with a link to the caller, for scheduled or background work.
- `@TraceClass` traces every method of a class, static ones included, except those whose name starts with `_` or is listed in `exclude`.
- `traceSpan(fn, options)`, `measureDuration(fn, options)` and `countCalls(fn, options)` do the same for plain functions.

Sync and promise-returning methods are supported, and Nest metadata on the method (routes, guards) is preserved. Without an SDK the decorators cost one no-op span.

A `BaseError` or `HttpException` below status 500 is recorded on the span (exception event, `error.type`) but leaves the status unset. Everything else sets `ERROR`. `error.type` is the `BaseError.code`, otherwise the error class name.

## Metrics

Inject `Metrics` for your own instruments. Instruments are cached by name, and histograms with unit `s` use `METRICS_DURATION_BUCKETS_S`. Keep attribute values few: an identifier as an attribute creates one series for each value.

```ts
import { Injectable } from '@nestjs/common';
import { Metrics } from '@archinest/observability';

@Injectable()
export class OrderLogic {
  private readonly queue: string[] = [];

  constructor(private readonly metrics: Metrics) {
    this.metrics.observableGauge('orders.queue.size', () => this.queue.length);
  }

  async place(channel: string): Promise<void> {
    this.metrics.counter('orders.created').add(1, { channel });
    this.metrics.upDownCounter('orders.inflight').increment();
    this.metrics.gauge('orders.queue.depth').set(this.queue.length);
    await this.metrics.histogram('orders.pricing.duration', { unit: 's' }).measure(async () => {}, { channel });
    this.metrics.upDownCounter('orders.inflight').decrement();
  }
}
```

The method decorators `@MeasureDuration` and `@CountCalls` name their instruments `class.method.duration` and `class.method.calls` in lower case. Each call carries `status` (`ok`, `error`, or `cancelled` for an `AbortError`) and `error.type` on failure; handled client errors count as `ok`. `MeasureDuration` records seconds with the configured buckets unless `unit: 'ms'` or `buckets` say otherwise.

`HttpMetricsInterceptor` is registered globally and records `app.http.server.request.duration` (seconds) and `app.http.server.active_requests` with `http.request.method`, and on the duration also `http.route` (the template, not the URL), `http.response.status_code` and `error.type`. The status is the one that the client received, so a failed request is recorded when its response ends, with the status that the exception filter chose. `error.type` is set for a status of 500 and above, and for a stream that failed after the response had started; a 4xx response has none. The names differ from the http instrumentation's own metrics on purpose so the two do not collide in Prometheus. Change the prefix with `httpMetricsPrefix`.

### Pushgateway

A process that ends before a scrape or an export interval can push its metrics.

```bash
export OTEL__METRICS_EXPORTER=pushgateway
export OTEL__PUSHGATEWAY__URL=http://localhost:9091
export OTEL__PUSHGATEWAY__JOB=nightly-report
```

The `instance` label defaults to `POD_NAME`, then `HOSTNAME`, then the host name, so replicas do not overwrite each other. Set `OTEL__PUSHGATEWAY__GROUPING_KEY` when several processes share a host. The group is deleted at shutdown unless `OTEL__PUSHGATEWAY__DELETE_ON_SHUTDOWN=false`, which a batch job needs if Prometheus must still read the result.

## Health

`HealthModule` mounts `GET /health/live` and `GET /health/ready`. OpenTelemetry does not need to be enabled for the probes. Liveness answers whether the process is up and by default checks nothing. Readiness runs every indicator in parallel with a timeout (`timeoutMs`, 3000 by default) and answers 200 or 503 with the full report.

List the adapters that the service depends on. `HealthModule` finds each one in the application and probes it. A check is named after its class, `typeorm` and `redis` here, and `{ name: 'reports', adapter: token }` gives it a name of your own.

```ts
import { HealthModule } from '@archinest/observability';
import { TypeOrmAdapter } from '@archinest/postgres-typeorm';
import { RedisAdapter } from '@archinest/redis';

export const adapterProbes = HealthModule.register({ readiness: [TypeOrmAdapter, RedisAdapter] });
```

For anything else, an indicator extends `HealthIndicator`, with a `name` and a `check()` that returns `{ status, details? }`.

```ts
import { HealthIndicator, HealthModule, MemoryHealthIndicator, TcpHealthIndicator, healthIndicator } from '@archinest/observability';
import type { HealthIndicatorResult } from '@archinest/observability';

export class QueueHealthIndicator extends HealthIndicator {
  readonly name = 'queue';

  check(): HealthIndicatorResult {
    return { status: 'up', details: { depth: 0 } };
  }
}

export const probesModule = HealthModule.register({
  readiness: [
    QueueHealthIndicator,
    healthIndicator('cache', () => true),
    new MemoryHealthIndicator(512 * 1024 * 1024),
    new TcpHealthIndicator('billing', 'billing.example.com', 443),
  ],
  timeoutMs: 2000,
});
```

```json
{ "status": "down", "checks": { "queue": { "status": "up", "latency_ms": 1.2 }, "cache": { "status": "down", "latency_ms": 3, "error": "TypeError" } } }
```

- Pass adapters of the application (a class, a port or a token), indicator classes (created by Nest with their dependencies; the `imports` option is available) or indicator instances. The checks of one probe need different names.
- A throwing or slow indicator is reported as `down`. The error is reduced to its class name unless `exposeErrors: true`.
- Built-ins: `healthIndicator(name, fn)`, `MemoryHealthIndicator`, `TcpHealthIndicator`, `ObservabilityHealthIndicator`. The last one needs the providers of `ObservabilityModule`.
- `HealthService` gives the same reports in code, through `liveness()` and `readiness()`.
- The options `path`, `livenessPath` and `readinessPath` change the URLs. `createHealthController` builds the controller if you want to mount it yourself.
- A global prefix also applies to these routes. They carry `@Public()` of `@archinest/core`, so the Keycloak guards let your orchestrator through without a token. `isPublic: false` protects them.

The [health checks tutorial](https://syntaxarc.github.io/ArchiNest/tutorials/health_checks/) covers database and Redis indicators, orchestrator probes and graceful shutdown.

## Redaction

`redactSensitive(value, { fields, censor })` returns a copy in which any key that contains a configured substring has its value replaced by the censor, at any depth, in plain objects, class instances, maps and sets. Case, `_` and `-` are ignored. It is safe for cycles and bounded in depth. The logger, `@TraceSpan` argument capture and the OTLP log bridge use it with `REDACT_FIELDS` and `REDACT_CENSOR`. `redactHeaders` and `redactUrl` (query parameters) are exported for your own code.

```ts
import { redactSensitive, redactUrl } from '@archinest/observability';

export const safeUser = redactSensitive({ user: 'ada', password: 'change-me', nested: { api_key: 'change-me' } });
export const safeUrl = redactUrl('https://example.com/callback?code=1&access_token=change-me');
```

Substring matching is broad, so `token` also hides `tokens_used`; narrow `REDACT_FIELDS` when that matters. Free text in a message is not inspected, so never build a message from a secret.

## Errors

| Situation | What happens |
| --- | --- |
| Invalid `OTEL__*` value (ratio, protocol, URL) | The configuration fails to load at boot and lists every issue |
| The SDK fails to start | The error is logged, the application runs without telemetry and the start is tried again every 30 seconds |
| `RequestContext.setActor` or `setAttribute` outside a request context | `Error`; wrap the call in `RequestContext.run` |
| Collector unreachable | The application keeps running: the batch is dropped and reported on the OpenTelemetry diagnostics channel (`OTEL_LOG_LEVEL=debug`) |
| The last batch cannot be delivered at shutdown | A warning is logged and the shutdown goes on |
| A standard `OTEL_*` variable has a value that cannot be used | A warning names the variable, and the setting keeps its value |

## Testing

`@archinest/observability/testing` exports `InMemoryTelemetry`, which starts the real SDK with in-memory span, metric and log exporters and no auto-instrumentation.

```ts
import { InMemoryTelemetry } from '@archinest/observability/testing';

export async function chargeTelemetry(): Promise<void> {
  const telemetry = new InMemoryTelemetry({ SERVICE_NAME: 'orders' });
  telemetry.start();

  await new PaymentLogic().charge('order-7', 'change-me');

  const span = telemetry.spanNamed('PaymentLogic.charge');
  console.log(span?.attributes['code.function.arg.cardToken']);
  console.log((await telemetry.metric('paymentlogic.charge.calls'))?.dataPoints[0]?.value);

  await telemetry.stop();
}
```

The span attribute is `***` and the counter value is `1`. `telemetry.logRecords` holds the exported log records.

OpenTelemetry's global providers are process wide, so stop the SDK between tests and do not run two telemetry fixtures in the same process at once.

## Known limits

- `nestjs` (`@opentelemetry/instrumentation-nestjs-core`) is not in the default `INSTRUMENTATIONS`, because `TracingInterceptor` already starts the handler span. Turning it on adds its `Create Nest App` span and, for HTTP, two spans per request: `Controller.handler`, around guards, interceptors and pipes, and one named after the method. Pass `tracingInterceptor: false` as well to avoid the second `Controller.handler` span; you then lose the handler span for gRPC and other transports, and the `EXCLUDED_URLS` filter on handler spans.
- Prisma and TypeORM instrumentations are loaded only if the optional packages are installed; `startObservability().instrumentations` lists what was enabled and what was unavailable.
- The attribute, event and link limits apply to spans, not to log records.
- `StartObservabilityOptions` takes your own `spanProcessors`, `metricReaders`, `logRecordProcessors` and `instrumentations`.
- Express and Fastify are both covered by tests that start a real application. `AppUtils.createHttpApp` of `@archinest/core` creates Express applications only.
- The general attribute limits apply to the attributes of span events and links. The JavaScript SDK has no general length limit, so `ATTRIBUTE_VALUE_LENGTH_LIMIT` applies to span attributes when `SPAN_ATTRIBUTE_VALUE_LENGTH_LIMIT` is unset.

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
