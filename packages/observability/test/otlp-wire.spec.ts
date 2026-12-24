import 'reflect-metadata';
import { execFile } from 'node:child_process';
import { Writable } from 'node:stream';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { trace } from '@opentelemetry/api';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LogsExporter, OtelConfigSection, OtlpCompression, OtlpProtocol } from '@archinest/core';
import { createStructuredLogger, shutdownObservability, startObservability, Metrics } from '../src/index.js';
import { OtlpReceiver, resourceAttribute, spanAttribute, spansOf } from './support/receiver.js';

const run = promisify(execFile);
const silent = new Writable({ write: (_chunk, _encoding, callback) => callback() });
const registerEntry = fileURLToPath(new URL('../dist/register.js', import.meta.url));
const appFixture = fileURLToPath(new URL('./fixtures/app.mjs', import.meta.url));
const nestFixture = fileURLToPath(new URL('./fixtures/nest-app.mjs', import.meta.url));

let receiver: OtlpReceiver;

beforeEach(async () => {
  receiver = new OtlpReceiver();
  await receiver.start();
});

afterEach(async () => {
  await shutdownObservability();
  await receiver.stop();
});

function configFor(overrides: Partial<OtelConfigSection>): OtelConfigSection {
  return Object.assign(new OtelConfigSection(), {
    IS_ENABLED: true,
    SERVICE_NAME: 'wire-test',
    INSTRUMENTATIONS: [],
    RESOURCE_DETECTORS: [],
    TRACES_SAMPLER: 'always_on',
    LOGS_EXPORTER: LogsExporter.Otlp,
    ...overrides,
  });
}

function emitEverything(config: OtelConfigSection): void {
  trace.getTracer('wire').startSpan('wire-span').end();
  new Metrics({ config }).counter('wire.counter').add(1);
  createStructuredLogger({ otel: { enabled: true }, destination: silent }).warn('wire log', { token: 'secret-value' });
}

describe('OTLP over HTTP', () => {
  it('delivers traces, metrics and logs as JSON to the shared endpoint with signal paths', async () => {
    const config = configFor({ PROTOCOL: OtlpProtocol.HttpJson, OTLP_ENDPOINT: receiver.origin });
    startObservability(config);

    emitEverything(config);
    await shutdownObservability();

    const traces = receiver.json('/v1/traces');
    expect(resourceAttribute(traces[0], 'service.name')).toBe('wire-test');
    expect(spansOf(traces).map((span) => span.name)).toContain('wire-span');
    expect(receiver.to('/v1/metrics')[0]?.body.toString()).toContain('wire.counter');
    const logBody = receiver.to('/v1/logs')[0]?.body.toString() ?? '';
    expect(logBody).toContain('wire log');
    expect(logBody).not.toContain('secret-value');
    expect(receiver.to('/v1/traces')[0]?.headers['content-type']).toBe('application/json');
  });

  it('sends protobuf with custom headers and gzip when configured', async () => {
    const config = configFor({
      PROTOCOL: OtlpProtocol.HttpProtobuf,
      OTLP_ENDPOINT: receiver.origin,
      OTLP_HEADERS: { 'x-team': 'core' },
      OTLP_COMPRESSION: OtlpCompression.Gzip,
    });
    startObservability(config);
    trace.getTracer('wire').startSpan('proto-span').end();

    await shutdownObservability();

    const [request] = receiver.to('/v1/traces');
    expect(request?.headers['content-type']).toBe('application/x-protobuf');
    expect(request?.headers['content-encoding']).toBe('gzip');
    expect(request?.headers['x-team']).toBe('core');
    expect(request?.body.includes(Buffer.from('proto-span'))).toBe(true);
  });

  it('authenticates against an Elastic APM server with the secret token', async () => {
    const config = configFor({
      PROTOCOL: OtlpProtocol.HttpProtobuf,
      APM_SERVER_URL: receiver.origin,
      APM_SECRET_TOKEN: 'apm-token',
    });
    startObservability(config);
    trace.getTracer('wire').startSpan('apm-span').end();

    await shutdownObservability();

    const [request] = receiver.to('/v1/traces');
    expect(request?.headers['authorization']).toBe('Bearer apm-token');
    expect(request?.body.includes(Buffer.from('apm-span'))).toBe(true);
  });

  it('reaches Sentry OTLP intake paths from a DSN with the sentry auth header', async () => {
    const config = configFor({ SENTRY_DSN: `http://sentrykey@127.0.0.1:${receiver.port}/42` });
    startObservability(config);
    trace.getTracer('wire').startSpan('sentry-span').end();
    createStructuredLogger({ otel: { enabled: true }, destination: silent }).error('sentry log');

    await shutdownObservability();

    const [traces] = receiver.to('/api/42/integration/otlp/v1/traces');
    expect(traces?.headers['x-sentry-auth']).toBe('sentry sentry_key=sentrykey');
    expect(traces?.body.includes(Buffer.from('sentry-span'))).toBe(true);
    expect(receiver.to('/api/42/integration/otlp/v1/logs')).toHaveLength(1);
    expect(receiver.to('/v1/metrics')).toHaveLength(0);
  });
});

describe.skipIf(!existsSync(registerEntry))('@archinest/observability/register', { timeout: 90_000 }, () => {
  it('instruments an ESM app started with the register entry first', async () => {
    const { stdout } = await run(process.execPath, [appFixture], {
      env: {
        PATH: process.env['PATH'] ?? '',
        OTEL__IS_ENABLED: 'true',
        OTEL__SERVICE_NAME: 'register-test',
        OTEL__PROTOCOL: 'http/json',
        OTEL__OTLP_ENDPOINT: receiver.origin,
        OTEL__TRACES_SAMPLER: 'always_on',
        OTEL__INSTRUMENTATIONS: 'http',
        OTEL__RESOURCE_DETECTORS: '',
        OTEL__EXCLUDED_URLS: '^/health',
      },
      timeout: 30000,
    });

    expect(stdout.trim()).toBe('done');
    const traces = receiver.json('/v1/traces');
    expect(resourceAttribute(traces[0], 'service.name')).toBe('register-test');
    const spans = spansOf(traces);
    const server = spans.find((span) => span.kind === 2);
    const client = spans.find((span) => span.kind === 3);
    expect(server && spanAttribute(server, 'http.request.method')).toBe('GET');
    expect(client).toBeDefined();
    expect(server?.traceId).toBe(client?.traceId);
    expect(server?.parentSpanId).toBe(client?.spanId);
    expect(spans.some((span) => spanAttribute(span, 'url.path') === '/health/ready')).toBe(false);
  });

  it('stays silent and exports nothing while disabled', async () => {
    const { stdout } = await run(process.execPath, [appFixture], {
      env: { PATH: process.env['PATH'] ?? '', OTEL__OTLP_ENDPOINT: receiver.origin, OTEL__PROTOCOL: 'http/json' },
      timeout: 30000,
    });

    expect(stdout.trim()).toBe('done');
    expect(receiver.requests).toEqual([]);
  });

  it('instruments a Nest application end to end and correlates logs with traces', async () => {
    const { stdout } = await run(process.execPath, [nestFixture], {
      env: {
        PATH: process.env['PATH'] ?? '',
        OTEL__IS_ENABLED: 'true',
        OTEL__SERVICE_NAME: 'nest-register-test',
        LOGGING__JSON: 'true',
        OTEL__PROTOCOL: 'http/json',
        OTEL__OTLP_ENDPOINT: receiver.origin,
        OTEL__TRACES_SAMPLER: 'always_on',
        OTEL__RESOURCE_DETECTORS: '',
        OTEL__LOGS_EXPORTER: 'otlp',
      },
      timeout: 60000,
    });

    const lines = stdout.trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);
    const response = lines.find((line) => line['status'] !== undefined);
    const log = lines.find((line) => line['message'] === 'order requested');
    expect(response?.['status']).toBe(200);
    expect(log).toMatchObject({ request_id: response?.['requestId'], service: 'nest-register-test', context: 'OrdersController' });

    const spans = spansOf(receiver.json('/v1/traces'));
    const server = spans.find((span) => span.kind === 2 && spanAttribute(span, 'url.path') === '/orders/5');
    const handlers = spans.filter((span) => span.name === 'OrdersController.show' || span.name === 'show');
    const [handler] = handlers;
    expect(server).toBeDefined();
    expect(handlers).toHaveLength(1);
    expect(handler?.traceId).toBe(server?.traceId);
    expect(log?.['trace_id']).toBe(server?.traceId);
    expect(spanAttribute(server!, 'http.route')).toBe('/orders/:id');
    expect(spanAttribute(server!, 'request.id')).toBe(response?.['requestId']);
    expect(receiver.to('/v1/logs')[0]?.body.toString()).toContain('order requested');
    expect(receiver.to('/v1/metrics').length).toBeGreaterThan(0);
  });

  it('keeps the request attributes on the server span when the nestjs instrumentation is turned on', async () => {
    await run(process.execPath, [nestFixture], {
      env: {
        PATH: process.env['PATH'] ?? '',
        OTEL__IS_ENABLED: 'true',
        OTEL__SERVICE_NAME: 'nest-instrumented-test',
        LOGGING__JSON: 'true',
        OTEL__PROTOCOL: 'http/json',
        OTEL__OTLP_ENDPOINT: receiver.origin,
        OTEL__TRACES_SAMPLER: 'always_on',
        OTEL__RESOURCE_DETECTORS: '',
        OTEL__INSTRUMENTATIONS: 'http,nestjs,undici',
      },
      timeout: 60000,
    });

    const spans = spansOf(receiver.json('/v1/traces'));
    const server = spans.find((span) => span.kind === 2);
    expect(spans.some((span) => spanAttribute(span, 'nestjs.type') === 'request_context')).toBe(true);
    expect(server && spanAttribute(server, 'http.route')).toBe('/orders/:id');
    expect(server && spanAttribute(server, 'request.id')).toBeDefined();
  });
});
