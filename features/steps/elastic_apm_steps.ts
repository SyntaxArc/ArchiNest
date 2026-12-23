import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { Given, Then, When } from '@cucumber/cucumber';
import { LogsExporter, OtelConfigSection, OtlpProtocol, TracesSampler } from '@archinest/core';
import { createStructuredLogger, shutdownObservability, startObservability } from '@archinest/observability';
import { trace } from '@opentelemetry/api';
import type { ScenarioContext } from '../scenario_context.js';
import { apmTarget, runAdapterSpans, storedEvent, storedLog, storedMetric } from '../test_apm.js';
import { ContainerManager, MinioTestContainer } from '../test_containers.js';
import { GrpcTestConfig, invoke, startGrpcServer } from '../test_grpc.js';
import { keycloakConfig, viaOf } from './keycloak_adapter_steps.js';

Given(/^adapter spans are exported to Elastic APM Server (directly|through the collector)$/, function (this: ScenarioContext, route: string) {
  apmTarget(this, route);
});

Given(
  /^OpenTelemetry traces, metrics and logs are exported to Elastic APM Server (directly|through the collector)$/,
  function (this: ScenarioContext, route: string) {
    const target = apmTarget(this, route);
    startObservability(
      Object.assign(new OtelConfigSection(), {
        IS_ENABLED: true,
        SERVICE_NAME: target.service,
        PROTOCOL: OtlpProtocol.Grpc,
        OTLP_ENDPOINT: target.endpoint,
        TRACES_SAMPLER: TracesSampler.AlwaysOn,
        LOGS_EXPORTER: LogsExporter.Otlp,
        INSTRUMENTATIONS: [],
        RESOURCE_DETECTORS: [],
        METRIC_EXPORT_INTERVAL_MS: 1000,
      }),
    );
    this.onCleanup(shutdownObservability);
  },
);

When('I log {string} inside a traced function', function (this: ScenarioContext, message: string) {
  trace.getTracer('apm').startActiveSpan('apm-log', (span) => {
    createStructuredLogger({ otel: { enabled: true }, destination: new Writable({ write: (_chunk, _encoding, done) => done() }) }).warn(message);
    this.store('logged-trace-id', span.spanContext().traceId);
    span.end();
  });
});

When('I call an instrumented gRPC TestMethod', async function (this: ScenarioContext) {
  const config = new GrpcTestConfig();
  config.OTEL.IS_ENABLED = true;
  config.OTEL.METRICS_ENABLED = true;
  const server = await startGrpcServer(this, { config });
  await invoke(server.url, 'unary_unary');
});

When('I create an instrumented Nest app and GET {string}', async function (this: ScenarioContext, path: string) {
  assert.equal(path, '/otel-ping');
  await runAdapterSpans(this, 'http', {});
});

When(
  'I create a realm named {string} with display name {string} using container adapter',
  async function (this: ScenarioContext, realm: string, displayName: string) {
    const config = keycloakConfig(
      {
        ADMIN_REALM: 'master',
        ADMIN_CLIENT_ID: 'admin-cli',
        ADMIN_CLIENT_SECRET: '',
        ADMIN_USERNAME: 'admin',
        ADMIN_PASSWORD: 'admin',
      },
      viaOf(this),
    );
    await runAdapterSpans(this, 'keycloakRealm', { ...Object.fromEntries(Object.entries(config)), realm, displayName });
  },
);

When('I upload and download an object through the MinIO adapter', async function (this: ScenarioContext) {
  const minio = ContainerManager.get('minio');
  await runAdapterSpans(this, 'minio', {
    ENDPOINT: minio.endpoint,
    ACCESS_KEY: MinioTestContainer.accessKey,
    SECRET_KEY: MinioTestContainer.secretKey,
  });
});

Then('Elastic APM Server should store the metric {string}', async function (this: ScenarioContext, name: string) {
  await storedMetric(this, name);
});

Then('Elastic APM Server should store the log {string} correlated with that trace', async function (this: ScenarioContext, message: string) {
  const log = await storedLog(this, message);
  assert.equal(log.trace?.id, this.require('logged-trace-id'));
});

Then(
  'Elastic APM Server should store a span of type {string} with subtype {string}',
  async function (this: ScenarioContext, type: string, subtype: string) {
    await storedEvent(
      this,
      (event) => event.processor?.event === 'span' && event.span?.type === type && event.span.subtype === subtype,
      `a ${type}/${subtype} span`,
    );
  },
);

Then('Elastic APM Server should store a {string} span named {string}', async function (this: ScenarioContext, type: string, name: string) {
  const found = await storedEvent(this, (event) => event.processor?.event === 'span' && event.span?.name === name, `a span named ${name}`);
  assert.equal(found.span?.type, type);
});
