# @archinest/observability

OpenTelemetry traces, metrics and logs for ArchiNest applications, structured pino logging with trace and request correlation, tracing and metric decorators, health probes and sensitive-field redaction. It ports the shape of ArchiPy's observability tutorial: providers are built from the config section (`OTEL__*`), not from the SDK's own environment auto-configuration.

Every APM backend is reached through OTLP. There is no vendor SDK in this package. Elastic APM, Grafana (Tempo, Loki, Mimir), Jaeger and Sentry all accept OTLP, so the same code and the same environment variables serve all of them.

```
npm install @archinest/observability @opentelemetry/api
```

`@opentelemetry/api` is a peer dependency so the application and the SDK share one copy. `pino-pretty`, `@opentelemetry/instrumentation-typeorm` and `@prisma/instrumentation` are optional peers.

## Quick start

1. Load the SDK before anything else. With ESM the most reliable way is a preload flag.

```
node --import @archinest/observability/register dist/main.js
```

A first-import file also works for CJS libraries such as Nest, Express, `pg` and `ioredis`:

```ts
import '@archinest/observability/register';
import { NestFactory } from '@nestjs/core';
```

`register` installs the ESM instrumentation hook, reads `APP__*`, `LOGGING__*` and `OTEL__*` from the environment, starts the SDK when `OTEL__IS_ENABLED=true` and flushes on `beforeExit`. It does nothing while OpenTelemetry is disabled.

2. Add the module to your app. The `OTEL` section is already part of core's `BaseConfig` (`OtelConfigSection` from `@archinest/core`), so the application config declares nothing.

```ts
export class AppConfig extends BaseConfig {}
```

```ts
ObservabilityModule.forRootAsync({
  inject: [AppConfig],
  useFactory: (config: AppConfig) => ({ config: config.OTEL, logging: config.LOGGING, app: config.APP }),
})
```

3. Use the structured logger and flush on shutdown.

```ts
const app = await NestFactory.create(AppModule, { bufferLogs: true });
app.useLogger(app.get(StructuredLogger));
app.enableShutdownHooks();
```

`register` reads the same `OTEL__*` variables that fill `BaseConfig.OTEL`. If your application replaces the section with a differently named field, call `startObservability(config.TELEMETRY, { app: config.APP })` yourself before the app is built.

## Configuration

`OtelConfigSection` (from `@archinest/core`, the `OTEL` field of `BaseConfig`) follows core's section style. Variables are `OTEL__FIELD`.

| Field | Default | Meaning |
| --- | --- | --- |
| `IS_ENABLED` | `false` | Master switch |
| `SERVICE_NAME`, `SERVICE_VERSION`, `ENVIRONMENT` | empty | Fall back to `APP__NAME`, `APP__VERSION`, `APP__ENVIRONMENT`, then to `unknown_service` |
| `SERVICE_INSTANCE_ID` | empty | Explicit `service.instance.id` |
| `RESOURCE_ATTRIBUTES` | `[]` | `key=value` pairs, comma separated |
| `RESOURCE_DETECTORS` | `service_instance,host,os` | Also `process`, `env` |
| `OTLP_ENDPOINT` | `http://localhost:4317` | Shared endpoint |
| `TRACES_ENDPOINT`, `METRICS_ENDPOINT`, `LOGS_ENDPOINT` | empty | Per-signal endpoint, used as given |
| `PROTOCOL` | `grpc` | `grpc`, `http/protobuf` or `http/json` |
| `OTLP_HEADERS` | `[]` | `key=value` pairs sent with every export |
| `OTLP_COMPRESSION`, `OTLP_TIMEOUT_MS` | `none`, `10000` | Export options |
| `TRACES_ENABLED`, `METRICS_ENABLED`, `LOGS_ENABLED` | `true` | Per-signal switches |
| `TRACES_SAMPLER`, `TRACES_SAMPLE_RATIO` | `parentbased_traceidratio`, `0.1` | `always_on`, `always_off`, `traceidratio` and the `parentbased_*` variants |
| `PROPAGATORS` | `tracecontext,baggage` | Also `b3`, `b3multi`, `none` |
| `METRICS_EXPORTER` | `otlp` | `otlp`, `pull` (Prometheus scrape server) or `pushgateway` |
| `PUSHGATEWAY_URL`, `PUSHGATEWAY_JOB` | empty | Pushgateway address, required for `pushgateway`; the job defaults to the service name |
| `PUSHGATEWAY_INTERVAL_MS`, `PUSHGATEWAY_TIMEOUT_MS` | `60000`, `10000` | Push interval and request timeout |
| `PUSHGATEWAY_GROUPING_KEY` | `[]` | Extra `key=value` grouping labels; `instance` defaults to the host name |
| `PUSHGATEWAY_DELETE_ON_SHUTDOWN` | `true` | Delete the group when the process shuts down |
| `METRIC_EXPORT_INTERVAL_MS` | `60000` | Periodic OTLP export interval |
| `METRICS_PULL_HOST`, `METRICS_PULL_PORT` | `0.0.0.0`, `8200` | Scrape server bind address, `/metrics` |
| `METRICS_DURATION_BUCKETS_S` | 5 ms to 10 s | Boundaries for histograms whose unit is `s` |
| `LOGS_EXPORTER`, `LOGS_LEVEL` | `console`, `info` | `console` keeps logs on stdout only, `otlp` also exports them |
| `INSTRUMENTATIONS` | all but `nestjs` | `http`, `grpc`, `nestjs`, `pg`, `mysql2`, `ioredis`, `redis`, `undici`, `aws-sdk`, `typeorm`, `prisma` |
| `EXCLUDED_URLS` | `/health` | Regular expressions matched against the path, skipped by http instrumentation and by the interceptors |
| `APM_SERVER_URL`, `APM_SECRET_TOKEN`, `APM_API_KEY` | empty | Elastic APM server over OTLP |
| `SENTRY_DSN` | empty | Sentry OTLP intake derived from the DSN |
| `REDACT_FIELDS`, `REDACT_CENSOR` | credential names, `***` | Redaction of logs and captured arguments |
| `USE_STANDARD_ENV` | `false` | Let `OTEL_*` variables fill settings still at their defaults |

The `grpc` instrumentation opens a client and a server span per call and carries the trace context in the call metadata with the configured propagators. The spans are named `grpc.<package.Service>/<Method>`. Start the process with `node --import @archinest/observability/register`, so that `@grpc/grpc-js` is instrumented before it is loaded.

The database instrumentations emit only the stable `db.system.name`. Elastic APM Server 9.6 reads the older `db.system` to recognise a database span, so every span with `db.system.name` also gets `db.system`, with the older value where the two differ (`microsoft.sql_server` becomes `mssql`).

Validation runs when the config loads, so a bad ratio, protocol or URL fails at boot with every issue listed.

Unreachable collectors never break the app: exporters log through the OpenTelemetry diagnostics channel (`OTEL_LOG_LEVEL=debug`) and drop the batch.

## Backends

All of these are the same three settings: endpoint, protocol, headers.

Generic collector, Jaeger, Grafana Tempo or Alloy:

```
OTEL__IS_ENABLED=true
OTEL__SERVICE_NAME=orders
OTEL__OTLP_ENDPOINT=http://collector:4317
```

Jaeger accepts OTLP natively on 4317 and 4318. Tempo, Loki and Mimir are fed by an Alloy or Collector pipeline that receives OTLP, or directly through their OTLP endpoints, for example `OTEL__PROTOCOL=http/protobuf` with `OTEL__OTLP_ENDPOINT=https://otlp-gateway.example/otlp` and `OTEL__OTLP_HEADERS=Authorization=Basic <token>`. With an HTTP protocol the shared endpoint gets `/v1/traces`, `/v1/metrics` and `/v1/logs` appended.

Elastic APM server (8.x, native OTLP intake):

```
OTEL__APM_SERVER_URL=https://apm.example:8200
OTEL__APM_SECRET_TOKEN=...
```

The token is sent as `Authorization: Bearer ...`. `OTEL__APM_API_KEY` sends `Authorization: ApiKey ...` instead. The protocol stays whatever `OTEL__PROTOCOL` says; the APM server speaks both gRPC and HTTP on the same port.

Sentry:

```
OTEL__SENTRY_DSN=https://<key>@o123.ingest.sentry.io/456
```

Traces and logs go to `<origin>/api/456/integration/otlp/v1/{traces,logs}` as `http/protobuf` with `x-sentry-auth: sentry sentry_key=<key>`. Sentry has no OTLP metrics intake, so metrics are not exported unless `OTEL__METRICS_ENDPOINT` points somewhere. This is trace and log ingestion only; it does not install `@sentry/node`, so unhandled-exception capture and release tracking stay with the Sentry SDK if you need them.

Endpoint precedence per signal: per-signal endpoint, then Sentry (traces, logs), then APM server, then the shared endpoint. To fan out to several backends at once, send to a Collector and let it do the routing.

## Logging

`StructuredLogger` implements Nest's `LoggerService` on pino. Output is one JSON object per line with `level` (label), ISO `time`, `message`, `context`, base fields `service`, `version`, `environment`, and per-call fields:

- `trace_id`, `span_id`, `trace_flags` of the active span
- `request_id`, `actor_id`, `actor_type` and any `RequestContext.setAttribute` values
- `err` for errors with `type`, `message`, `stack`, own properties and the `cause` chain

`LOGGING__LEVEL` and `LOGGING__JSON` come from core's section. With `JSON=false` and `pino-pretty` installed the output is human readable; without it the logger stays on JSON.

```ts
logger.log('order created', 'OrderLogic');
logger.log({ message: 'order created', orderId: 7, password: 'x' });
logger.error('payment failed', new Error('card declined'), 'PaymentLogic');
logger.child({ tenant: 'acme' }).warn('slow tenant');
```

With `LOGS_EXPORTER=otlp` each record is also emitted as an OpenTelemetry log record with severity, body, attributes and trace context, honouring `LOGS_LEVEL`. Redaction happens before both outputs.

### Request context

`ObservabilityModule` registers `nestjs-cls` (`registerCls: false` if the app already has a global `ClsModule`, for example through `PostgresModule`) and a middleware that creates the context, takes `x-request-id` when it is well formed or generates a UUID, stores it as the CLS id and echoes it on the response.

```ts
constructor(private readonly context: RequestContext) {}

this.context.setActor({ id: user.id, type: 'user', roles: user.roles });
this.context.requestId;
```

An auth guard calls `setActor`. From then on logs, the server span (`enduser.id`) and the handler span carry the actor.

## Tracing

`TracingInterceptor` is registered globally. It starts a span named `Controller.handler` around every handler (any transport), records errors, and enriches the server span created by the http instrumentation with `request.id`, `enduser.id` and `http.route`, also when another instrumentation has opened a span in between.

Status follows ArchiPy: a `BaseError` or `HttpException` below 500 is recorded on the span (exception event, `error.type`) but leaves the status unset; everything else sets `ERROR`. `error.type` is the `BaseError.code`, otherwise the error class name.

```ts
@Traced({ captureArgs: ['orderId'] })
async load(orderId: string): Promise<Order> { ... }

@TracedRoot({ name: 'nightly.sync' })
async sync(): Promise<void> { ... }

@TracedClass()
export class PricingLogic { ... }
```

`@Traced` options: `name`, `kind`, `attributes`, `captureArgs` (parameter names or indexes, recorded as `code.function.arg.<name>` and redacted by key), `root` (new trace with a link to the caller). Sync and promise-returning methods are supported; Nest metadata on the method (routes, guards) is preserved. Without an SDK the decorators cost one no-op span.

## Metrics

```ts
constructor(private readonly metrics: Metrics) {}

this.metrics.counter('orders.created').add(1, { channel: 'web' });
this.metrics.upDownCounter('jobs.inflight').increment();
this.metrics.gauge('queue.depth').set(depth);
this.metrics.observableGauge('pool.size', () => pool.size);
await this.metrics.histogram('db.query.duration', { unit: 's' }).measure(() => run(), { table: 'orders' });
```

Histograms with unit `s` use `METRICS_DURATION_BUCKETS_S`. Instruments are cached by name.

Method decorators mirror ArchiPy's `measure_duration` and `count_calls`:

```ts
@MeasureDuration({ attributes: { layer: 'logic' } })
@CountCalls()
async charge(): Promise<void> { ... }
```

Names default to `class.method.duration` and `class.method.calls` in lower case. Each call carries `status` (`ok` or `error`) and `error.type` on failure; handled client errors count as `ok`.

`HttpMetricsInterceptor` is registered globally and records `app.http.server.request.duration` (seconds) and `app.http.server.active_requests` with `http.request.method`, `http.route` (the template, not the URL), `http.response.status_code` and `error.type`. The names differ from the http instrumentation's own metrics on purpose so the two do not collide in Prometheus. Change the prefix with `httpMetricsPrefix`.

Pass `tracingInterceptor: false` or `httpMetricsInterceptor: false` to `forRoot` to leave either out.

## Health

```ts
HealthModule.register({
  liveness: [],
  readiness: [PostgresHealthIndicator, ObservabilityHealthIndicator, healthIndicator('cache', () => redis.ping())],
  timeoutMs: 3000,
})
```

This mounts `GET /health/live` and `GET /health/ready`. Liveness answers whether the process is up and by default checks nothing. Readiness runs every indicator in parallel with a timeout and answers 200 or 503 with the full report:

```json
{ "status": "down", "checks": { "db": { "status": "up", "latency_ms": 1.2 }, "cache": { "status": "down", "latency_ms": 3, "error": "TypeError" } } }
```

Indicators extend the abstract `HealthIndicator` (a `name` and a `check()` returning `{ status, details? }`). Pass classes (resolved by Nest with their dependencies, `imports` is available) or instances. A throwing or slow indicator is reported as `down`; the error is reduced to its class name unless `exposeErrors: true`. Built-ins: `healthIndicator(name, fn)`, `MemoryHealthIndicator`, `TcpHealthIndicator`, `ObservabilityHealthIndicator`. `createHealthController` builds the controller if you want to mount it yourself, with custom `path`, `livenessPath` and `readinessPath`.

## Redaction

`redactSensitive(value, { fields, censor })` returns a copy with any key containing a configured substring (case-insensitive) replaced by the censor, at any depth, safe for cycles and bounded in depth. The logger, `@Traced` argument capture and the OTLP log bridge use it with `REDACT_FIELDS` and `REDACT_CENSOR`. `redactHeaders` and `redactUrl` (query parameters) are exported for your own code. Substring matching is deliberately broad, so `token` also hides `tokens_used`; narrow `REDACT_FIELDS` when that matters.

## Testing

`@archinest/observability/testing` exports `InMemoryTelemetry`, which starts the real SDK with in-memory span, metric and log exporters and no auto-instrumentation.

```ts
const telemetry = new InMemoryTelemetry({ SERVICE_NAME: 'test' });
telemetry.start();

await logic.createOrder(input);

expect(telemetry.spanNamed('OrderLogic.createOrder')?.status.code).toBe(SpanStatusCode.UNSET);
expect((await telemetry.metric('orders.created'))?.dataPoints[0]?.value).toBe(1);
expect(telemetry.logRecords[0]?.body).toBe('order created');
await telemetry.stop();
```

OpenTelemetry's global providers are process wide, so stop the SDK between tests and do not run two telemetry fixtures in the same process at once.

### Integration test

`npm run test:integration -- packages/observability/test` starts an `otel/opentelemetry-collector-contrib` container with a file exporter, runs `test/collector.integration.spec.ts` against its gRPC and HTTP receivers for all three protocols, reads what the collector wrote, and stops the container. Set `ARCHINEST_TEST_OTLP_GRPC_ENDPOINT`, `ARCHINEST_TEST_OTLP_HTTP_ENDPOINT` and `ARCHINEST_TEST_COLLECTOR_OUTPUT` together to use another collector instead.

`test/otlp-wire.spec.ts` needs no Docker. It runs a local OTLP receiver and checks the wire format, auth headers, signal paths, Sentry and Elastic APM routing, and starts real child processes through `@archinest/observability/register` (a plain http app and a Nest app) to prove the ESM hook and instrumentation work end to end. It uses `dist`, so run the build first.

## Migration

The config section moved to core and the package no longer exports it. Each symbol has one import path.

| Before | After |
| --- | --- |
| `ObservabilityConfigSection` from `@archinest/observability` | `OtelConfigSection` from `@archinest/core` |
| `OtlpProtocol`, `OtlpCompression`, `TracesSampler`, `MetricsExporter`, `LogsExporter` from `@archinest/observability` | the same names from `@archinest/core` |
| `PROPAGATOR_NAMES`, `INSTRUMENTATION_NAMES`, `RESOURCE_DETECTOR_NAMES`, `DEFAULT_REDACT_FIELDS`, `isSentryDsn` from `@archinest/observability` | the same names from `@archinest/core` |
| `OTEL = new ObservabilityConfigSection()` in the application config | delete it, `BaseConfig` already has `OTEL` |

Errors: `ObservabilityError`, `ObservabilityStartError` and `toObservabilityError` are deleted. `startObservability` now throws core's `ConfigurationError` (code `CONFIGURATION_ERROR`, message `OpenTelemetry SDK failed to start`, details `{ service }`, the original error as `cause`). Catch `ConfigurationError` instead of `ObservabilityStartError`; the code `OBSERVABILITY_START_FAILED` no longer exists.

File moves, relevant only to deep imports (the package exports `.`, `./register` and `./testing`, which are unchanged): `src/configs/*` is gone, `src/errors/*` is gone, `src/observability.{options,tokens,service,health}.ts` moved to `src/nest/`, and `src/sdk/{exporters,instrumentations,propagators,resource,sampler,otlp-targets}.ts` moved to `src/sdk/building-blocks/`.

## Known limits

- `nestjs` (`@opentelemetry/instrumentation-nestjs-core`) is not in the default `INSTRUMENTATIONS`, because `TracingInterceptor` already starts the handler span. Turning it on adds its `Create Nest App` span and, for HTTP, two spans per request: `Controller.handler`, around guards, interceptors and pipes, and one named after the method. Pass `tracingInterceptor: false` as well to avoid the second `Controller.handler` span; you then lose the handler span for gRPC and other transports, the `EXCLUDED_URLS` filter on handler spans.
- Prisma and TypeORM instrumentations are loaded only if the optional packages are installed; `startObservability().instrumentations` lists what was enabled and what was unavailable.
- Metrics can be exported over OTLP, pulled by Prometheus or pushed to a Pushgateway (`OTEL__METRICS_EXPORTER`).
- Span and log batch processor sizes, per-signal certificates and attribute limits are not exposed as config. Use `StartObservabilityOptions` (custom `spanProcessors`, `metricReaders`, `logRecordProcessors`, `instrumentations`) when you need them.
- Only the Express adapter is covered by tests.
