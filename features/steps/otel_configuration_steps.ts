import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import { trace } from '@opentelemetry/api';
import {
  BaseConfig,
  ConfigError,
  DEFAULT_REDACT_FIELDS,
  LogsExporter,
  OtelConfigSection,
  OtlpCompression,
  OtlpProtocol,
  TracesSampler,
  isSentryDsn,
} from '@archinest/core';
import {
  Metrics,
  applyStandardEnv,
  createResource,
  createStructuredLogger,
  loadObservabilityConfig,
  resolveOtlpTarget,
  resolveService,
  shutdownObservability,
  startObservability,
} from '@archinest/observability';
import type { OtlpTarget, Signal } from '@archinest/observability';
import { GrpcReceiver } from '../../packages/observability/test/support/grpc-receiver.js';
import { OtlpReceiver } from '../../packages/observability/test/support/receiver.js';
import { recordSampleSpans } from '../../packages/observability/test/support/sample-spans.js';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

function config(world: ScenarioContext): OtelConfigSection {
  return world.require<OtelConfigSection>('otel-config');
}

function environment(table: DataTable): Record<string, string> {
  return Object.fromEntries(table.hashes().map((row) => [row['name'] as string, row['value'] as string]));
}

Given('an OpenTelemetry config built from:', function (this: ScenarioContext, source: string) {
  const section = new OtelConfigSection();
  Object.assign(section, JSON.parse(source) as Record<string, unknown>);
  this.store('otel-config', section);
});

Given('the standard OTEL environment:', function (this: ScenarioContext, table: DataTable) {
  this.store('standard-env', environment(table));
});

Given('the OpenTelemetry environment variables:', function (this: ScenarioContext, table: DataTable) {
  this.store('otel-env', environment(table));
});

Given('the process environment:', function (this: ScenarioContext, table: DataTable) {
  for (const [name, value] of Object.entries(environment(table))) {
    const previous = process.env[name];
    process.env[name] = value;
    this.onCleanup(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
});

When('the OpenTelemetry config is validated', function (this: ScenarioContext) {
  this.store('otel-issues', config(this).validate());
});

When('the Sentry DSN {string} is set on the config', function (this: ScenarioContext, dsn: string) {
  config(this).SENTRY_DSN = dsn;
});

When('the standard environment is applied', function (this: ScenarioContext) {
  applyStandardEnv(config(this), this.require<Record<string, string>>('standard-env'));
});

When('the OpenTelemetry configuration is loaded from the environment', async function (this: ScenarioContext) {
  const env = this.require<Record<string, string>>('otel-env');
  const error = await captureError(() => {
    this.store('otel-config', BaseConfig.load({ env }).OTEL);
  });
  this.store('error', error);
  if (error instanceof ConfigError) this.store('config-issues', error.issues);
});

When('the observability configuration is loaded from the environment', async function (this: ScenarioContext) {
  const loaded = await loadObservabilityConfig({ env: this.require<Record<string, string>>('otel-env') });
  this.store('otel-config', loaded.OTEL);
});

Then('the OpenTelemetry config is valid', function (this: ScenarioContext) {
  assert.deepEqual(this.require<string[]>('otel-issues'), []);
});

Then('the OpenTelemetry config is invalid', function (this: ScenarioContext) {
  assert.notDeepEqual(this.require<string[]>('otel-issues'), []);
});

Then('the OpenTelemetry config has the issue {string}', function (this: ScenarioContext, fragment: string) {
  const issues = this.require<string[]>('otel-issues');
  assert.ok(issues.some((issue) => issue.includes(fragment)), `no issue contains "${fragment}": ${issues.join(' | ')}`);
});

Then('the OpenTelemetry configuration issues include {string}', function (this: ScenarioContext, fragment: string) {
  const issues = this.require<string[]>('config-issues');
  assert.ok(issues.some((issue) => issue.includes(fragment)), `no issue contains "${fragment}": ${issues.join(' | ')}`);
});

Then(/^the effective setting "([A-Z_]+)" is (.+)$/, function (this: ScenarioContext, name: string, literal: string) {
  const actual = (config(this) as unknown as Record<string, unknown>)[name];
  assert.deepEqual(actual ?? null, JSON.parse(literal) as unknown);
});

Then('the Sentry DSN {string} is {word} for the DSN check', function (this: ScenarioContext, dsn: string, outcome: string) {
  assert.equal(isSentryDsn(dsn), outcome === 'valid');
});

Then(
  'the default redact fields include {string}, {string}, {string} and {string}',
  function (this: ScenarioContext, first: string, second: string, third: string, fourth: string) {
    for (const name of [first, second, third, fourth]) assert.ok(DEFAULT_REDACT_FIELDS.includes(name), `${name} is not redacted by default`);
    assert.deepEqual(config(this).REDACT_FIELDS, [...DEFAULT_REDACT_FIELDS]);
  },
);

interface ResourceLike {
  attributes: Record<string, unknown>;
  waitForAsyncAttributes?: () => Promise<void>;
}

function attributes(world: ScenarioContext): Record<string, unknown> {
  return world.require<ResourceLike>('otel-resource').attributes;
}

function target(world: ScenarioContext): OtlpTarget {
  const resolved = world.get<OtlpTarget>('otlp-target');
  assert.ok(resolved !== undefined, 'no OTLP target was resolved');
  return resolved;
}

When('the resource is created from the config', async function (this: ScenarioContext) {
  const resource = createResource(config(this)) as unknown as ResourceLike;
  await resource.waitForAsyncAttributes?.();
  this.store('otel-resource', resource);
});

When('the OTLP target of the {word} signal is resolved', async function (this: ScenarioContext, signal: string) {
  let resolved: OtlpTarget | undefined;
  this.store(
    'error',
    await captureError(() => {
      resolved = resolveOtlpTarget(config(this), signal as Signal);
    }),
  );
  this.store('otlp-target', resolved);
});

Then('the resource attribute {string} is {string}', function (this: ScenarioContext, name: string, value: string) {
  assert.equal(attributes(this)[name], value);
});

Then('the resource has the attribute {string}', function (this: ScenarioContext, name: string) {
  assert.ok(name in attributes(this), `the resource has no ${name}`);
});

Then('the resource does not have the attribute {string}', function (this: ScenarioContext, name: string) {
  assert.ok(!(name in attributes(this)), `the resource unexpectedly has ${name}`);
});

Then('the resolved service name is {string}', function (this: ScenarioContext, name: string) {
  assert.equal(resolveService(config(this)).name, name);
});

Then('the OTLP target url is {string}', function (this: ScenarioContext, url: string) {
  assert.equal(target(this).url, url);
});

Then('the OTLP target protocol is {string}', function (this: ScenarioContext, protocol: string) {
  assert.equal(target(this).protocol, protocol);
});

Then('the OTLP target source is {string}', function (this: ScenarioContext, source: string) {
  assert.equal(target(this).source, source);
});

Then('the OTLP target header {string} is {string}', function (this: ScenarioContext, name: string, value: string) {
  assert.equal(target(this).headers[name], value);
});

Then('there is no OTLP target', function (this: ScenarioContext) {
  assert.equal(this.get('otlp-target'), undefined);
});

Then('building an OpenTelemetry config from the following fails with {string}:', function (this: ScenarioContext, fragment: string, source: string) {
  const issues = Object.assign(new OtelConfigSection(), JSON.parse(source) as Partial<OtelConfigSection>).validate();
  assert.ok(issues.some((issue) => issue.includes(fragment)), `no issue contains "${fragment}": ${issues.join(' | ')}`);
});

const MEBIBYTE = 1024 * 1024;
const RESOURCE_SPANS_TAG = 0x0a;
const silent = new Writable({ write: (_chunk, _encoding, callback) => callback() });

interface Arrival {
  signal: string;
  compressed: boolean;
  headers: Record<string, unknown>;
  body: Buffer;
  wireBytes: number;
}

interface SdkTracer {
  startSpan(name: string): { setAttribute(key: string, value: string): unknown };
}

function builtProvider(world: ScenarioContext): { getTracer(name: string): SdkTracer } {
  return world.require('tracer-provider');
}

function internal<T>(owner: object, field: string): T {
  const value = Reflect.get(owner, field) as T | undefined;
  assert.ok(value !== undefined, `the OpenTelemetry SDK no longer keeps ${field}`);
  return value;
}

async function collector(world: ScenarioContext, protocol: OtlpProtocol): Promise<{ origin: string; arrivals(): Arrival[] }> {
  if (protocol === OtlpProtocol.Grpc) {
    const receiver = new GrpcReceiver();
    await receiver.start();
    world.onCleanup(() => receiver.stop());
    return {
      origin: `http://127.0.0.1:${receiver.port}`,
      arrivals: () => receiver.calls.map((call) => ({ ...call, headers: call.metadata })),
    };
  }
  const receiver = new OtlpReceiver();
  await receiver.start();
  world.onCleanup(() => receiver.stop());
  return {
    origin: receiver.origin,
    arrivals: () =>
      receiver.requests.map((request) => ({
        signal: request.url.split('/').pop() ?? '',
        compressed: request.headers['content-encoding'] === 'gzip',
        headers: request.headers,
        body: request.body,
        wireBytes: request.wireBytes,
      })),
  };
}

async function exported(
  world: ScenarioContext,
  overrides: Partial<OtelConfigSection>,
  emit: (section: OtelConfigSection) => void,
): Promise<Arrival[]> {
  const section = Object.assign(config(world), overrides);
  const target = await collector(world, section.PROTOCOL);
  Object.assign(section, {
    IS_ENABLED: true,
    OTLP_ENDPOINT: target.origin,
    TRACES_SAMPLER: TracesSampler.AlwaysOn,
    LOGS_EXPORTER: LogsExporter.Otlp,
    SYSTEM_METRICS_ENABLED: false,
    INSTRUMENTATIONS: [],
    RESOURCE_DETECTORS: [],
  });
  world.onCleanup(shutdownObservability);
  assert.ok(startObservability(section).started, 'the OpenTelemetry SDK did not start');
  emit(section);
  await shutdownObservability();
  return target.arrivals();
}

function emitEverySignal(section: OtelConfigSection): void {
  trace.getTracer('bdd').startSpan('bdd-span').end();
  new Metrics({ config: section }).counter('bdd.counter').add(1);
  createStructuredLogger({ otel: { enabled: true }, destination: silent }).warn('bdd log');
}

async function everySignal(world: ScenarioContext): Promise<Arrival[]> {
  const known = world.get<Arrival[]>('arrivals');
  if (known !== undefined) return known;
  const arrivals = await exported(world, {}, emitEverySignal);
  assert.deepEqual(arrivals.map((arrival) => arrival.signal).sort(), ['logs', 'metrics', 'traces']);
  world.store('arrivals', arrivals);
  return arrivals;
}

function resourceSpansCount(body: Buffer): number {
  let offset = 0;
  let count = 0;
  while (offset < body.length) {
    assert.equal(body[offset], RESOURCE_SPANS_TAG, 'the body is not a trace export request');
    offset += 1;
    let length = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = body[offset] ?? 0;
      offset += 1;
      length += (byte & 0x7f) * 2 ** shift;
      if (byte < 0x80) break;
    }
    offset += length;
    count += 1;
  }
  assert.equal(offset, body.length, 'the trace export request is cut short');
  return count;
}

When(/^the tracer provider is built from the (?:effective )?config$/, function (this: ScenarioContext) {
  const section = Object.assign(config(this), { IS_ENABLED: true });
  this.onCleanup(shutdownObservability);
  const handle = startObservability(section, { metricReaders: [], logRecordProcessors: [], instrumentations: false });
  assert.ok(handle.started, 'the OpenTelemetry SDK did not start');
  const provider = trace.getTracerProvider() as { getDelegate?: () => object };
  this.store('tracer-provider', provider.getDelegate?.() ?? provider);
});

Then('the sampler description contains {string}', function (this: ScenarioContext, text: string) {
  const description = internal<{ toString(): string }>(builtProvider(this).getTracer('bdd'), '_sampler').toString();
  assert.ok(description.includes(text), description);
});

Then(
  'the span batch processor holds queue {int}, batch {int}, delay {int} and timeout {int}',
  function (this: ScenarioContext, queue: number, batch: number, delay: number, timeout: number) {
    const processors = internal<object[]>(internal<object>(builtProvider(this), '_activeSpanProcessor'), '_spanProcessors');
    const processor = processors.find((candidate) => Reflect.has(candidate, '_maxQueueSize'));
    assert.ok(processor !== undefined, 'the tracer provider has no batch span processor');
    const held = ['_maxQueueSize', '_maxExportBatchSize', '_scheduledDelayMillis', '_exportTimeoutMillis'].map((field) =>
      internal<number>(processor, field),
    );
    assert.deepEqual(held, [queue, batch, delay, timeout]);
  },
);

Then(
  'the span limits are span attributes {int}, span attribute length {int}, event and link attributes {int}, events {int} and links {int}',
  function (this: ScenarioContext, attributes: number, length: number, nested: number, events: number, links: number) {
    const limits = internal<Record<string, number>>(builtProvider(this).getTracer('bdd'), '_spanLimits');
    assert.deepEqual(limits, {
      attributeCountLimit: attributes,
      attributeValueLengthLimit: length,
      attributePerEventCountLimit: nested,
      attributePerLinkCountLimit: nested,
      eventCountLimit: events,
      linkCountLimit: links,
    });
  },
);

When('a span is recorded with {int} attributes holding the value {string}', function (this: ScenarioContext, count: number, value: string) {
  const span = builtProvider(this).getTracer('limits').startSpan('capped');
  for (let index = 0; index < count; index += 1) span.setAttribute(`key${index}`, value);
  this.store('limited-attributes', Object.values(internal<Record<string, unknown>>(span, 'attributes')));
});

Then('the recorded span keeps {int} attributes with the value {string}', function (this: ScenarioContext, count: number, value: string) {
  assert.deepEqual(this.require<unknown[]>('limited-attributes'), Array.from({ length: count }, () => value));
});

When('the OTLP exporters are created from the config', async function (this: ScenarioContext) {
  await everySignal(this);
});

Then('every OTLP exporter compresses with gzip', function (this: ScenarioContext) {
  for (const arrival of this.require<Arrival[]>('arrivals')) assert.ok(arrival.compressed, `${arrival.signal} was not compressed`);
});

Then('no OTLP exporter compresses', function (this: ScenarioContext) {
  for (const arrival of this.require<Arrival[]>('arrivals')) assert.ok(!arrival.compressed, `${arrival.signal} was compressed`);
});

Then(
  'the {word} exporter built from the effective config sends the headers {}',
  async function (this: ScenarioContext, signal: string, headers: string) {
    const sent = (await everySignal(this)).find((arrival) => arrival.signal === signal)?.headers ?? {};
    const expected = JSON.parse(headers) as Record<string, string>;
    assert.deepEqual(Object.fromEntries(Object.keys(expected).map((name) => [name, sent[name.toLowerCase()]])), expected);
  },
);

When('the HTTP span exporter of the config sends one span to a local collector', async function (this: ScenarioContext) {
  const overrides = { METRICS_ENABLED: false, LOGS_ENABLED: false };
  this.store('arrivals', await exported(this, overrides, () => recordSampleSpans(trace.getTracer('bdd'), 1, 3)));
});

Then('the collector received a valid trace request {word}', function (this: ScenarioContext, state: string) {
  const arrivals = this.require<Arrival[]>('arrivals');
  assert.deepEqual(arrivals.map((arrival) => arrival.signal), ['traces']);
  assert.equal(arrivals[0]?.compressed, state === 'gzip-encoded');
  assert.equal(resourceSpansCount(arrivals[0]?.body ?? Buffer.alloc(0)), 1);
});

When(
  'the gRPC span exporter of the config sends {int} spans to a local collector with compression {string}',
  async function (this: ScenarioContext, count: number, compression: string) {
    const overrides = {
      PROTOCOL: OtlpProtocol.Grpc,
      OTLP_COMPRESSION: compression as OtlpCompression,
      METRICS_ENABLED: false,
      LOGS_ENABLED: false,
    };
    const arrivals = await exported(this, overrides, () => recordSampleSpans(trace.getTracer('bdd'), count, 25, 4000));
    assert.deepEqual(arrivals.map((arrival) => arrival.compressed), [compression === OtlpCompression.Gzip]);
    const sent = this.get<Record<string, number>>('grpc-bytes') ?? {};
    sent[compression] = arrivals[0]?.wireBytes ?? 0;
    this.store('grpc-bytes', sent);
  },
);

Then('the gzip export sent less than {float} of the bytes of the uncompressed export', function (this: ScenarioContext, fraction: number) {
  const sent = this.require<Record<string, number>>('grpc-bytes');
  assert.ok((sent['gzip'] ?? 0) > 0 && (sent['none'] ?? 0) > 0, JSON.stringify(sent));
  assert.ok((sent['gzip'] ?? 0) < fraction * (sent['none'] ?? 0), JSON.stringify(sent));
});

Then(
  'a full default batch of spans with {int} attributes and a {int} character stack trace each encodes to under {int} MiB',
  async function (this: ScenarioContext, attributes: number, stackTrace: number, mebibytes: number) {
    const count = config(this).SPAN_BATCH_MAX_EXPORT_BATCH_SIZE;
    const overrides = { PROTOCOL: OtlpProtocol.Grpc, METRICS_ENABLED: false, LOGS_ENABLED: false };
    const arrivals = await exported(this, overrides, () => recordSampleSpans(trace.getTracer('bdd'), count, attributes, stackTrace));
    assert.equal(arrivals.length, 1, `the batch of ${count} spans was sent in ${arrivals.length} messages`);
    const body = arrivals[0]?.body ?? Buffer.alloc(0);
    assert.ok(body.length > count * stackTrace, `${body.length} bytes cannot hold ${count} spans`);
    assert.ok(body.length < mebibytes * MEBIBYTE, `${body.length} bytes for ${count} spans`);
    this.store('full-batch', body);
  },
);

Then('gzip makes that batch at least {float} times smaller', function (this: ScenarioContext, ratio: number) {
  const body = this.require<Buffer>('full-batch');
  const compressed = gzipSync(body).length;
  assert.ok(body.length / compressed >= ratio, `${body.length} bytes compress to ${compressed}`);
});

Then('the OpenTelemetry SDK is {word}', function (this: ScenarioContext, state: string) {
  const section = applyStandardEnv(config(this), this.require<Record<string, string>>('standard-env'));
  this.onCleanup(shutdownObservability);
  const handle = startObservability(section, {
    spanProcessors: [],
    metricReaders: [],
    logRecordProcessors: [],
    instrumentations: false,
  });
  assert.equal(handle.started, state === 'enabled');
});
