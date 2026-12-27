import 'reflect-metadata';
import { Writable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { Logger } from '@nestjs/common';
import { trace } from '@opentelemetry/api';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { LogsExporter, OtelConfigSection, OtlpCompression, OtlpProtocol } from '@archinest/core';
import { Metrics, createStructuredLogger, shutdownObservability, startObservability } from '../src/index.js';
import { GrpcReceiver } from './support/grpc-receiver.js';
import type { GrpcServerTls } from './support/grpc-receiver.js';
import { OtlpReceiver } from './support/receiver.js';
import { recordSampleSpans } from './support/sample-spans.js';
import { SilentServer } from './support/tcp.js';
import { createTlsFiles } from './support/tls.js';

const silent = new Writable({ write: (_chunk, _encoding, callback) => callback() });
const tls = createTlsFiles();
const GRPC_MESSAGE_LIMIT = 4 * 1024 * 1024;
const cleanups: Array<() => unknown> = [];

afterEach(async () => {
  await shutdownObservability();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

afterAll(() => tls?.remove());

function configFor(overrides: Partial<OtelConfigSection>): OtelConfigSection {
  return Object.assign(new OtelConfigSection(), {
    IS_ENABLED: true,
    SERVICE_NAME: 'grpc-wire-test',
    INSTRUMENTATIONS: [],
    RESOURCE_DETECTORS: [],
    TRACES_SAMPLER: 'always_on',
    LOGS_EXPORTER: LogsExporter.Otlp,
    SYSTEM_METRICS_ENABLED: false,
    TIMEOUT: 3,
    ...overrides,
  });
}

function tracesOnly(overrides: Partial<OtelConfigSection>): OtelConfigSection {
  return configFor({ METRICS_ENABLED: false, LOGS_ENABLED: false, ...overrides });
}

async function grpcReceiver(serverTls?: GrpcServerTls): Promise<GrpcReceiver> {
  const receiver = new GrpcReceiver();
  await receiver.start(serverTls);
  cleanups.push(() => receiver.stop());
  return receiver;
}

async function httpReceiver(...args: Parameters<OtlpReceiver['start']>): Promise<OtlpReceiver> {
  const receiver = new OtlpReceiver();
  await receiver.start(...args);
  cleanups.push(() => receiver.stop());
  return receiver;
}

function serverTls(requireClientCertificate = false): GrpcServerTls {
  return { ca: tls!.ca, key: tls!.serverKey, certificate: tls!.serverCertificate, requireClientCertificate };
}

function warnings(): () => string[] {
  const spy = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  return () => spy.mock.calls.map(([message]) => String(message));
}

async function exportSpan(config: OtelConfigSection): Promise<number> {
  expect(startObservability(config).started).toBe(true);
  trace.getTracer('wire').startSpan('wire-span').end();
  const started = Date.now();
  await shutdownObservability();
  return Date.now() - started;
}

async function exportEverything(config: OtelConfigSection, spans = 1): Promise<void> {
  expect(startObservability(config).started).toBe(true);
  const tracer = trace.getTracer('wire');
  for (let index = 0; index < spans; index += 1) {
    tracer.startSpan('wire-span', { attributes: { 'wire.text': 'x'.repeat(200), 'wire.index': index } }).end();
  }
  new Metrics({ config }).counter('wire.counter').add(1);
  createStructuredLogger({ otel: { enabled: true }, destination: silent }).warn('wire log');
  await shutdownObservability();
}

describe('OTLP over gRPC', () => {
  it('delivers traces, metrics and logs to their services', async () => {
    const receiver = await grpcReceiver();

    await exportEverything(configFor({ OTLP_ENDPOINT: `http://127.0.0.1:${receiver.port}` }));

    expect(receiver.signals()).toEqual(['logs', 'metrics', 'traces']);
    expect(receiver.of('traces')[0]?.body.includes(Buffer.from('wire-span'))).toBe(true);
    expect(receiver.of('traces')[0]?.body.includes(Buffer.from('grpc-wire-test'))).toBe(true);
    expect(receiver.of('metrics')[0]?.body.includes(Buffer.from('wire.counter'))).toBe(true);
    expect(receiver.of('logs')[0]?.body.includes(Buffer.from('wire log'))).toBe(true);
  });

  it('sends the headers as lower-case metadata and lets signal headers replace the shared ones', async () => {
    const receiver = await grpcReceiver();

    await exportEverything(
      configFor({
        OTLP_ENDPOINT: `http://127.0.0.1:${receiver.port}`,
        OTLP_HEADERS: { 'X-Team': 'core', Authorization: 'Bearer shared' },
        TRACES_HEADERS: { 'X-Signal': 'traces' },
      }),
    );

    expect(receiver.of('traces')[0]?.metadata).toMatchObject({ 'x-signal': 'traces' });
    expect(receiver.of('traces')[0]?.metadata).not.toHaveProperty('x-team');
    expect(receiver.of('traces')[0]?.metadata).not.toHaveProperty('authorization');
    for (const signal of ['metrics', 'logs'] as const) {
      expect(receiver.of(signal)[0]?.metadata).toMatchObject({ 'x-team': 'core', authorization: 'Bearer shared' });
      expect(receiver.of(signal)[0]?.metadata).not.toHaveProperty('x-signal');
    }
  });

  it('sends each signal to its own endpoint', async () => {
    const shared = await grpcReceiver();
    const tracesOnlyReceiver = await grpcReceiver();

    await exportEverything(
      configFor({
        OTLP_ENDPOINT: `http://127.0.0.1:${shared.port}`,
        TRACES_ENDPOINT: `http://127.0.0.1:${tracesOnlyReceiver.port}`,
      }),
    );

    expect(tracesOnlyReceiver.signals()).toEqual(['traces']);
    expect(shared.signals()).toEqual(['logs', 'metrics']);
  });

  it('compresses every signal with gzip only when asked', async () => {
    const traceBytes: Record<string, number> = {};
    for (const compression of [OtlpCompression.None, OtlpCompression.Gzip]) {
      const receiver = await grpcReceiver();
      const isGzip = compression === OtlpCompression.Gzip;

      await exportEverything(
        configFor({ OTLP_ENDPOINT: `http://127.0.0.1:${receiver.port}`, OTLP_COMPRESSION: compression }),
        200,
      );

      expect(receiver.signals()).toEqual(['logs', 'metrics', 'traces']);
      for (const call of receiver.calls) {
        expect(call.compressed).toBe(isGzip);
        expect(call.encoding).toBe(isGzip ? 'gzip' : undefined);
      }
      expect(receiver.of('traces')[0]?.body.includes(Buffer.from('wire-span'))).toBe(true);
      traceBytes[compression] = receiver.of('traces')[0]!.wireBytes;
    }

    expect(traceBytes[OtlpCompression.None]).toBeGreaterThan(40_000);
    expect(traceBytes[OtlpCompression.Gzip]).toBeLessThan(traceBytes[OtlpCompression.None]! / 3);
  });

  it('keeps a full default batch of error spans in one message under the 4 MiB limit of a gRPC server', async () => {
    const receiver = await grpcReceiver();
    const config = tracesOnly({ OTLP_ENDPOINT: `http://127.0.0.1:${receiver.port}` });
    const batch = config.SPAN_BATCH_MAX_EXPORT_BATCH_SIZE;
    expect(startObservability(config).started).toBe(true);

    recordSampleSpans(trace.getTracer('wire'), batch, 25, 4000);
    await shutdownObservability();

    const [call, ...others] = receiver.of('traces');
    expect(others).toEqual([]);
    expect(call?.body.toString('latin1').split('exception.stacktrace').length).toBe(batch + 1);
    expect(call?.wireBytes).toBeGreaterThan(GRPC_MESSAGE_LIMIT / 2);
    expect(call?.wireBytes).toBeLessThan(GRPC_MESSAGE_LIMIT);
    expect(gzipSync(call!.body).length * 1.5).toBeLessThan(call!.body.length);
  });

  it('talks plaintext to an https address when the connection is marked insecure', async () => {
    const receiver = await grpcReceiver();

    await exportSpan(tracesOnly({ OTLP_ENDPOINT: `https://127.0.0.1:${receiver.port}`, OTLP_INSECURE: true }));

    expect(receiver.signals()).toEqual(['traces']);
  });

  it('lets a signal override the shared insecure flag', async () => {
    const receiver = await grpcReceiver();
    const warned = warnings();

    await exportEverything(
      configFor({
        OTLP_ENDPOINT: `https://localhost:${receiver.port}`,
        OTLP_INSECURE: true,
        TRACES_INSECURE: false,
        TIMEOUT: 1,
      }),
    );

    expect(receiver.signals()).toEqual(['logs', 'metrics']);
    expect(warned().join('\n')).toContain('OpenTelemetry could not export the last telemetry');
  });

  it('gives up after the timeout and still finishes the shutdown when the collector never answers', async () => {
    const collector = new SilentServer();
    await collector.start();
    cleanups.push(() => collector.stop());
    const warned = warnings();

    const elapsed = await exportSpan(tracesOnly({ OTLP_ENDPOINT: `http://127.0.0.1:${collector.port}`, TIMEOUT: 0.5 }));

    expect(elapsed).toBeGreaterThanOrEqual(400);
    expect(elapsed).toBeLessThan(5_000);
    expect(warned().join('\n')).toContain('OpenTelemetry could not export the last telemetry');
  });

  it('finishes the shutdown with a warning when nothing listens at the endpoint', async () => {
    const receiver = new GrpcReceiver();
    await receiver.start();
    const port = receiver.port;
    await receiver.stop();
    const warned = warnings();

    const elapsed = await exportSpan(tracesOnly({ OTLP_ENDPOINT: `http://127.0.0.1:${port}`, TIMEOUT: 1 }));

    expect(elapsed).toBeLessThan(5_000);
    expect(warned().join('\n')).toContain('OpenTelemetry could not export the last telemetry');
  });
});

describe.skipIf(tls === undefined)('OTLP over gRPC with TLS', () => {
  it('verifies the collector with the configured certificate authority', async () => {
    const receiver = await grpcReceiver(serverTls());

    await exportEverything(configFor({ OTLP_ENDPOINT: `https://localhost:${receiver.port}`, OTLP_CERTIFICATE: tls!.ca }));

    expect(receiver.signals()).toEqual(['logs', 'metrics', 'traces']);
  });

  it('refuses a collector whose certificate is not trusted', async () => {
    const receiver = await grpcReceiver(serverTls());
    const warned = warnings();

    await exportSpan(tracesOnly({ OTLP_ENDPOINT: `https://localhost:${receiver.port}`, TIMEOUT: 1 }));

    expect(receiver.calls).toEqual([]);
    expect(warned().join('\n')).toContain('OpenTelemetry could not export the last telemetry');
  });

  it('presents the client certificate to a collector that asks for one', async () => {
    const receiver = await grpcReceiver(serverTls(true));

    await exportEverything(
      configFor({
        OTLP_ENDPOINT: `https://localhost:${receiver.port}`,
        OTLP_CERTIFICATE: tls!.ca,
        OTLP_CLIENT_CERTIFICATE: tls!.clientCertificate,
        OTLP_CLIENT_KEY: tls!.clientKey,
      }),
    );

    expect(receiver.signals()).toEqual(['logs', 'metrics', 'traces']);
  });

  it('is turned away without a client certificate when the collector asks for one', async () => {
    const receiver = await grpcReceiver(serverTls(true));
    const warned = warnings();

    await exportSpan(
      tracesOnly({ OTLP_ENDPOINT: `https://localhost:${receiver.port}`, OTLP_CERTIFICATE: tls!.ca, TIMEOUT: 1 }),
    );

    expect(receiver.calls).toEqual([]);
    expect(warned().join('\n')).toContain('OpenTelemetry could not export the last telemetry');
  });

  it('uses the certificate of a signal for that signal only', async () => {
    const secure = await grpcReceiver(serverTls());
    const plain = await grpcReceiver();

    await exportEverything(
      configFor({
        OTLP_ENDPOINT: `http://127.0.0.1:${plain.port}`,
        TRACES_ENDPOINT: `https://localhost:${secure.port}`,
        TRACES_CERTIFICATE: tls!.ca,
      }),
    );

    expect(secure.signals()).toEqual(['traces']);
    expect(plain.signals()).toEqual(['logs', 'metrics']);
  });

  it('sends protobuf over HTTP with mutual TLS, gzip and headers', async () => {
    const receiver = await httpReceiver({ ca: tls!.ca, key: tls!.serverKey, certificate: tls!.serverCertificate });

    await exportEverything(
      configFor({
        PROTOCOL: OtlpProtocol.HttpProtobuf,
        OTLP_ENDPOINT: receiver.origin,
        OTLP_CERTIFICATE: tls!.ca,
        OTLP_CLIENT_CERTIFICATE: tls!.clientCertificate,
        OTLP_CLIENT_KEY: tls!.clientKey,
        OTLP_COMPRESSION: OtlpCompression.Gzip,
        OTLP_HEADERS: { 'x-team': 'core' },
      }),
    );

    for (const path of ['/v1/traces', '/v1/metrics', '/v1/logs']) {
      const [request] = receiver.to(path);
      expect(request?.clientName).toBe('archinest-test-client');
      expect(request?.headers['content-type']).toBe('application/x-protobuf');
      expect(request?.headers['content-encoding']).toBe('gzip');
      expect(request?.headers['x-team']).toBe('core');
    }
    expect(receiver.to('/v1/traces')[0]?.body.includes(Buffer.from('wire-span'))).toBe(true);
  });

  it('refuses an HTTP collector whose certificate is not trusted', async () => {
    const receiver = await httpReceiver({ ca: tls!.ca, key: tls!.serverKey, certificate: tls!.serverCertificate });
    const warned = warnings();

    await exportSpan(tracesOnly({ PROTOCOL: OtlpProtocol.HttpProtobuf, OTLP_ENDPOINT: receiver.origin, TIMEOUT: 1 }));

    expect(receiver.requests).toEqual([]);
    expect(warned().join('\n')).toContain('OpenTelemetry could not export the last telemetry');
  });
});

describe('the exporter environment without USE_STANDARD_ENV', () => {
  const STANDARD = {
    OTEL_EXPORTER_OTLP_HEADERS: 'x-leak=shared',
    OTEL_EXPORTER_OTLP_TRACES_HEADERS: 'x-leak-traces=1',
    OTEL_EXPORTER_OTLP_METRICS_HEADERS: 'x-leak-metrics=1',
    OTEL_EXPORTER_OTLP_LOGS_HEADERS: 'x-leak-logs=1',
    OTEL_EXPORTER_OTLP_COMPRESSION: 'gzip',
    OTEL_EXPORTER_OTLP_TIMEOUT: '1',
    OTEL_EXPORTER_OTLP_CERTIFICATE: '/nonexistent/ca.pem',
    OTEL_EXPORTER_OTLP_CLIENT_KEY: '/nonexistent/client.key',
    OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE: '/nonexistent/client.pem',
    OTEL_EXPORTER_OTLP_INSECURE: 'false',
  };
  const LEAKS = ['x-leak', 'x-leak-traces', 'x-leak-metrics', 'x-leak-logs'];

  function stubStandard(decoy: string): void {
    for (const [name, value] of Object.entries(STANDARD)) vi.stubEnv(name, value);
    for (const name of ['', 'TRACES_', 'METRICS_', 'LOGS_']) vi.stubEnv(`OTEL_EXPORTER_OTLP_${name}ENDPOINT`, decoy);
  }

  it('keeps the standard variables away from the gRPC exporters and leaves them as they were', async () => {
    const receiver = await grpcReceiver();
    const decoy = await grpcReceiver();
    stubStandard(`http://127.0.0.1:${decoy.port}`);

    await exportEverything(configFor({ OTLP_ENDPOINT: `http://127.0.0.1:${receiver.port}`, OTLP_HEADERS: { 'x-team': 'core' } }));

    expect(decoy.calls).toEqual([]);
    expect(receiver.signals()).toEqual(['logs', 'metrics', 'traces']);
    for (const call of receiver.calls) {
      expect(call.metadata).toMatchObject({ 'x-team': 'core' });
      for (const leak of LEAKS) expect(call.metadata).not.toHaveProperty(leak);
      expect(call.compressed).toBe(false);
    }
    for (const [name, value] of Object.entries(STANDARD)) expect(process.env[name]).toBe(value);
  });

  it.each([OtlpProtocol.HttpJson, OtlpProtocol.HttpProtobuf])(
    'keeps the standard variables away from the %s exporters and leaves them as they were',
    async (protocol) => {
      const receiver = await httpReceiver();
      const decoy = await httpReceiver();
      stubStandard(decoy.origin);

      await exportEverything(configFor({ PROTOCOL: protocol, OTLP_ENDPOINT: receiver.origin, OTLP_HEADERS: { 'x-team': 'core' } }));

      expect(decoy.requests).toEqual([]);
      expect(receiver.requests.map((request) => request.url).sort()).toEqual(['/v1/logs', '/v1/metrics', '/v1/traces']);
      for (const request of receiver.requests) {
        expect(request.headers['x-team']).toBe('core');
        for (const leak of LEAKS) expect(request.headers).not.toHaveProperty(leak);
        expect(request.headers).not.toHaveProperty('content-encoding');
      }
      for (const [name, value] of Object.entries(STANDARD)) expect(process.env[name]).toBe(value);
    },
  );

  it('applies the standard variables to the wire once USE_STANDARD_ENV is on', async () => {
    const receiver = await grpcReceiver();
    vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', `http://127.0.0.1:${receiver.port}`);
    vi.stubEnv('OTEL_EXPORTER_OTLP_HEADERS', 'X-Team=core,Authorization=Bearer%20shared');
    vi.stubEnv('OTEL_EXPORTER_OTLP_LOGS_HEADERS', 'x-signal=logs');
    vi.stubEnv('OTEL_EXPORTER_OTLP_COMPRESSION', 'GZIP');
    vi.stubEnv('OTEL_SERVICE_NAME', 'standard-name');
    const config = Object.assign(new OtelConfigSection(), {
      IS_ENABLED: true,
      USE_STANDARD_ENV: true,
      INSTRUMENTATIONS: [],
      RESOURCE_DETECTORS: [],
      TRACES_SAMPLER: 'always_on',
      LOGS_EXPORTER: LogsExporter.Otlp,
      SYSTEM_METRICS_ENABLED: false,
    });

    await exportEverything(config);

    expect(receiver.signals()).toEqual(['logs', 'metrics', 'traces']);
    expect(receiver.of('traces')[0]?.metadata).toMatchObject({ 'x-team': 'core', authorization: 'Bearer shared' });
    expect(receiver.of('logs')[0]?.metadata).toMatchObject({ 'x-signal': 'logs' });
    expect(receiver.of('logs')[0]?.metadata).not.toHaveProperty('x-team');
    for (const call of receiver.calls) expect(call.encoding).toBe('gzip');
    expect(receiver.of('traces')[0]?.body.includes(Buffer.from('standard-name'))).toBe(true);
  });
});
