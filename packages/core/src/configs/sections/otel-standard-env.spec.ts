import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { applyStandardEnv } from './otel-standard-env.js';
import { OtelConfigSection, OtlpCompression, OtlpProtocol, TracesSampler } from './otel.section.js';

type Env = Record<string, string>;

const TOGETHER = 'Ignoring the standard OTEL_* variables: together they make an invalid configuration';

function optedIn(): OtelConfigSection {
  const section = new OtelConfigSection();
  section.USE_STANDARD_ENV = true;
  return section;
}

const apply = (env: Env, section: OtelConfigSection = optedIn()): OtelConfigSection => applyStandardEnv(section, env);

const valueOf = (section: OtelConfigSection, field: string): unknown => (section as unknown as Record<string, unknown>)[field];

const everyField = (section: OtelConfigSection): Record<string, unknown> =>
  Object.fromEntries(Object.getOwnPropertyNames(section).map((field) => [field, valueOf(section, field)]));

const tlsRows = ['', 'TRACES_', 'METRICS_', 'LOGS_'].flatMap((signal): [string, string, unknown, string, Env][] => {
  const variable = `OTEL_EXPORTER_OTLP_${signal}`;
  const field = signal === '' ? 'OTLP_' : signal;
  return [
    [`${variable}CERTIFICATE`, '/tls/ca.pem', '/tls/ca.pem', `${field}CERTIFICATE`, {}],
    [`${variable}CLIENT_CERTIFICATE`, '/tls/c.pem', '/tls/c.pem', `${field}CLIENT_CERTIFICATE`, { [`${variable}CLIENT_KEY`]: '/tls/c.key' }],
    [`${variable}CLIENT_KEY`, '/tls/c.key', '/tls/c.key', `${field}CLIENT_KEY`, { [`${variable}CLIENT_CERTIFICATE`]: '/tls/c.pem' }],
    [`${variable}INSECURE`, 'true', true, `${field}INSECURE`, {}],
  ];
});

const signalRows = ['TRACES', 'METRICS', 'LOGS'].flatMap((signal): [string, string, unknown, string, Env][] => [
  [`OTEL_EXPORTER_OTLP_${signal}_ENDPOINT`, 'https://signal:4318/v1', 'https://signal:4318/v1', `${signal}_ENDPOINT`, {}],
  [`OTEL_EXPORTER_OTLP_${signal}_HEADERS`, 'tenant=org', { tenant: 'org' }, `${signal}_HEADERS`, {}],
]);

const limitRows = [
  'ATTRIBUTE_COUNT_LIMIT',
  'ATTRIBUTE_VALUE_LENGTH_LIMIT',
  'SPAN_ATTRIBUTE_COUNT_LIMIT',
  'SPAN_ATTRIBUTE_VALUE_LENGTH_LIMIT',
  'SPAN_EVENT_COUNT_LIMIT',
  'SPAN_LINK_COUNT_LIMIT',
].map((field): [string, string, unknown, string, Env] => [`OTEL_${field}`, '30', 30, field, {}]);

const rows: [string, string, unknown, string, Env][] = [
  ['OTEL_SERVICE_NAME', 'billing', 'billing', 'SERVICE_NAME', {}],
  ['OTEL_EXPORTER_OTLP_ENDPOINT', 'http://collector:4318', 'http://collector:4318', 'OTLP_ENDPOINT', {}],
  ['OTEL_EXPORTER_OTLP_PROTOCOL', 'http/json', OtlpProtocol.HttpJson, 'PROTOCOL', {}],
  ['OTEL_EXPORTER_OTLP_HEADERS', 'a=1,b=2', { a: '1', b: '2' }, 'OTLP_HEADERS', {}],
  ['OTEL_EXPORTER_OTLP_TIMEOUT', '2500', 2.5, 'TIMEOUT', {}],
  ['OTEL_EXPORTER_OTLP_COMPRESSION', 'gzip', OtlpCompression.Gzip, 'OTLP_COMPRESSION', {}],
  ['OTEL_PROPAGATORS', 'tracecontext,b3', ['tracecontext', 'b3'], 'PROPAGATORS', {}],
  ['OTEL_BSP_SCHEDULE_DELAY', '10', 10, 'SPAN_BATCH_SCHEDULE_DELAY_MS', {}],
  ['OTEL_BSP_EXPORT_TIMEOUT', '20', 20, 'SPAN_BATCH_EXPORT_TIMEOUT_MS', {}],
  ['OTEL_BSP_MAX_QUEUE_SIZE', '8000', 8000, 'SPAN_BATCH_MAX_QUEUE_SIZE', {}],
  ['OTEL_BSP_MAX_EXPORT_BATCH_SIZE', '100', 100, 'SPAN_BATCH_MAX_EXPORT_BATCH_SIZE', {}],
  ['OTEL_BLRP_SCHEDULE_DELAY', '30', 30, 'LOG_BATCH_SCHEDULE_DELAY_MS', {}],
  ['OTEL_BLRP_EXPORT_TIMEOUT', '40', 40, 'LOG_BATCH_EXPORT_TIMEOUT_MS', {}],
  ['OTEL_BLRP_MAX_QUEUE_SIZE', '9000', 9000, 'LOG_BATCH_MAX_QUEUE_SIZE', {}],
  ['OTEL_BLRP_MAX_EXPORT_BATCH_SIZE', '200', 200, 'LOG_BATCH_MAX_EXPORT_BATCH_SIZE', {}],
  ['OTEL_METRIC_EXPORT_INTERVAL', '15000', 15_000, 'METRIC_EXPORT_INTERVAL_MS', {}],
  ['OTEL_TRACES_SAMPLER', 'always_off', TracesSampler.AlwaysOff, 'TRACES_SAMPLER', {}],
  ['OTEL_TRACES_SAMPLER_ARG', '0.25', 0.25, 'TRACES_SAMPLE_RATIO', { OTEL_TRACES_SAMPLER: 'traceidratio' }],
  ...signalRows,
  ...tlsRows,
  ...limitRows,
];

describe('applyStandardEnv', () => {
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('leaves the section alone unless USE_STANDARD_ENV is on', () => {
    const env = Object.fromEntries(rows.map(([variable, raw]) => [variable, raw]));

    const section = applyStandardEnv(new OtelConfigSection(), { ...env, OTEL_SDK_DISABLED: 'true' });

    expect(everyField(section)).toEqual(everyField(new OtelConfigSection()));
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(rows)('reads %s', (variable, raw, expected, field, companions) => {
    const section = apply({ ...companions, [variable]: raw });

    expect(valueOf(section, field)).toEqual(expected);
    expect(warn).not.toHaveBeenCalled();
  });

  it('never overwrites a setting that differs from its default', () => {
    const section = optedIn();
    Object.assign(section, {
      SERVICE_NAME: 'explicit',
      OTLP_HEADERS: { mine: '1' },
      TRACES_HEADERS: {},
      OTLP_INSECURE: false,
      SPAN_LINK_COUNT_LIMIT: 0,
      TIMEOUT: 3,
    });

    apply(
      {
        OTEL_SERVICE_NAME: 'from-env',
        OTEL_EXPORTER_OTLP_HEADERS: 'other=2',
        OTEL_EXPORTER_OTLP_TRACES_HEADERS: 'other=2',
        OTEL_EXPORTER_OTLP_INSECURE: 'true',
        OTEL_SPAN_LINK_COUNT_LIMIT: '9',
        OTEL_EXPORTER_OTLP_TIMEOUT: '9000',
      },
      section,
    );

    expect(section.SERVICE_NAME).toBe('explicit');
    expect(section.OTLP_HEADERS).toEqual({ mine: '1' });
    expect(section.TRACES_HEADERS).toEqual({});
    expect(section.OTLP_INSECURE).toBe(false);
    expect(section.SPAN_LINK_COUNT_LIMIT).toBe(0);
    expect(section.TIMEOUT).toBe(3);
    expect(warn).not.toHaveBeenCalled();
  });

  it('treats a value written in code that equals the default as unset', () => {
    const section = optedIn();
    section.PROTOCOL = OtlpProtocol.Grpc;

    apply({ OTEL_EXPORTER_OTLP_PROTOCOL: 'http/protobuf' }, section);

    expect(section.PROTOCOL).toBe(OtlpProtocol.HttpProtobuf);
  });

  it('trims, decodes and lower-cases header pairs and skips the ones without a key', () => {
    const section = apply({
      OTEL_EXPORTER_OTLP_HEADERS: ' X-A=a%20b , Authorization=Bearer%20t,X%2DB=c=d,nothing,=empty, =blank,X-Bad=%zz',
    });

    expect(section.OTLP_HEADERS).toEqual({ 'x-a': 'a b', authorization: 'Bearer t', 'x-b': 'c=d', 'x-bad': '%zz' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('skips a header variable without any usable pair, so the shared headers still reach that signal', () => {
    const section = apply({ OTEL_EXPORTER_OTLP_HEADERS: 'team=core', OTEL_EXPORTER_OTLP_TRACES_HEADERS: 'secret-token' });

    expect(section.OTLP_HEADERS).toEqual({ team: 'core' });
    expect(section.TRACES_HEADERS).toBeUndefined();
    expect(warn.mock.calls).toEqual([['Ignoring invalid OTEL_EXPORTER_OTLP_TRACES_HEADERS']]);
  });

  it.each([
    ['OTEL_EXPORTER_OTLP_COMPRESSION', 'GZIP', 'OTLP_COMPRESSION', 'gzip'],
    ['OTEL_TRACES_SAMPLER', 'TraceIdRatio', 'TRACES_SAMPLER', 'traceidratio'],
    ['OTEL_EXPORTER_OTLP_INSECURE', 'False', 'OTLP_INSECURE', false],
    ['OTEL_EXPORTER_OTLP_INSECURE', 'TRUE', 'OTLP_INSECURE', true],
    ['OTEL_PROPAGATORS', ' B3, none ', 'PROPAGATORS', ['b3', 'none']],
    ['OTEL_EXPORTER_OTLP_TIMEOUT', '100', 'TIMEOUT', 0.1],
    ['OTEL_SPAN_EVENT_COUNT_LIMIT', '0', 'SPAN_EVENT_COUNT_LIMIT', 0],
    ['OTEL_METRIC_EXPORT_INTERVAL', '1', 'METRIC_EXPORT_INTERVAL_MS', 1],
    ['OTEL_SERVICE_NAME', '  billing  ', 'SERVICE_NAME', 'billing'],
  ])('normalizes %s=%j', (variable, raw, field, expected) => {
    expect(valueOf(apply({ [variable]: raw }), field)).toEqual(expected);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['OTEL_EXPORTER_OTLP_PROTOCOL', 'GRPC', 'PROTOCOL'],
    ['OTEL_EXPORTER_OTLP_COMPRESSION', 'br', 'OTLP_COMPRESSION'],
    ['OTEL_TRACES_SAMPLER', 'jaeger_remote', 'TRACES_SAMPLER'],
    ['OTEL_EXPORTER_OTLP_INSECURE', '1', 'OTLP_INSECURE'],
    ['OTEL_EXPORTER_OTLP_LOGS_INSECURE', 'yes', 'LOGS_INSECURE'],
    ['OTEL_PROPAGATORS', 'b3,zipkin', 'PROPAGATORS'],
    ['OTEL_PROPAGATORS', ',', 'PROPAGATORS'],
    ['OTEL_EXPORTER_OTLP_TIMEOUT', '99', 'TIMEOUT'],
    ['OTEL_EXPORTER_OTLP_TIMEOUT', 'soon', 'TIMEOUT'],
    ['OTEL_BSP_SCHEDULE_DELAY', '0', 'SPAN_BATCH_SCHEDULE_DELAY_MS'],
    ['OTEL_BLRP_MAX_QUEUE_SIZE', '1.5', 'LOG_BATCH_MAX_QUEUE_SIZE'],
    ['OTEL_BSP_EXPORT_TIMEOUT', 'many', 'SPAN_BATCH_EXPORT_TIMEOUT_MS'],
    ['OTEL_ATTRIBUTE_COUNT_LIMIT', '-1', 'ATTRIBUTE_COUNT_LIMIT'],
    ['OTEL_SPAN_LINK_COUNT_LIMIT', '2.5', 'SPAN_LINK_COUNT_LIMIT'],
    ['OTEL_METRIC_EXPORT_INTERVAL', '0', 'METRIC_EXPORT_INTERVAL_MS'],
  ])('skips %s=%j with a warning and applies the others', (variable, raw, field) => {
    const section = apply({ [variable]: raw, OTEL_SERVICE_NAME: 'billing' });

    expect(valueOf(section, field)).toEqual(valueOf(new OtelConfigSection(), field));
    expect(section.SERVICE_NAME).toBe('billing');
    expect(warn.mock.calls).toEqual([[`Ignoring invalid ${variable}=${JSON.stringify(raw)}`]]);
  });

  it.each([
    ['OTEL_EXPORTER_OTLP_ENDPOINT', 'user:secret@collector:4317', 'OTLP_ENDPOINT'],
    ['OTEL_EXPORTER_OTLP_TRACES_ENDPOINT', 'ftp://user:secret@collector', 'TRACES_ENDPOINT'],
    ['OTEL_EXPORTER_OTLP_METRICS_ENDPOINT', 'collector', 'METRICS_ENDPOINT'],
    ['OTEL_EXPORTER_OTLP_LOGS_ENDPOINT', '/v1/logs', 'LOGS_ENDPOINT'],
  ])('names %s in the warning without printing its value', (variable, raw, field) => {
    const section = apply({ [variable]: raw });

    expect(valueOf(section, field)).toEqual(valueOf(new OtelConfigSection(), field));
    expect(warn.mock.calls).toEqual([[`Ignoring invalid ${variable}`]]);
  });

  it.each(['', '   '])('counts the value %j as unset', (raw) => {
    const env = Object.fromEntries([...rows.map(([variable]) => [variable, raw]), ['OTEL_SDK_DISABLED', raw]]);

    const section = apply(env);

    expect(everyField(section)).toEqual(everyField(optedIn()));
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(['traceidratio', 'parentbased_traceidratio'])('reads the sampler argument with the %s sampler', (sampler) => {
    const section = apply({ OTEL_TRACES_SAMPLER: sampler, OTEL_TRACES_SAMPLER_ARG: '1' });

    expect(section.TRACES_SAMPLER).toBe(sampler);
    expect(section.TRACES_SAMPLE_RATIO).toBe(1);
  });

  it.each<Env>([{}, { OTEL_TRACES_SAMPLER: 'always_on' }, { OTEL_TRACES_SAMPLER: 'nope' }])(
    'does not read the sampler argument next to %j',
    (env) => {
      expect(apply({ ...env, OTEL_TRACES_SAMPLER_ARG: '0.5' }).TRACES_SAMPLE_RATIO).toBe(0.1);
    },
  );

  it('does not read the sampler argument when the section already chose its sampler', () => {
    const section = optedIn();
    section.TRACES_SAMPLER = TracesSampler.TraceIdRatio;

    apply({ OTEL_TRACES_SAMPLER: 'traceidratio', OTEL_TRACES_SAMPLER_ARG: '0.5' }, section);

    expect(section.TRACES_SAMPLE_RATIO).toBe(0.1);
  });

  it.each(['7', '-0.1', 'half'])('keeps the default ratio for the sampler argument %j and still applies the sampler', (raw) => {
    const section = apply({ OTEL_TRACES_SAMPLER: 'traceidratio', OTEL_TRACES_SAMPLER_ARG: raw });

    expect(section.TRACES_SAMPLER).toBe(TracesSampler.TraceIdRatio);
    expect(section.TRACES_SAMPLE_RATIO).toBe(0.1);
    expect(warn.mock.calls).toEqual([[`Ignoring invalid OTEL_TRACES_SAMPLER_ARG=${JSON.stringify(raw)}`]]);
  });

  it.each(['CLIENT_CERTIFICATE', 'CLIENT_KEY', 'TRACES_CLIENT_CERTIFICATE'])(
    'ignores every variable when %s comes without its pair',
    (suffix) => {
      const section = apply({ [`OTEL_EXPORTER_OTLP_${suffix}`]: '/tls/file', OTEL_SERVICE_NAME: 'billing' });

      expect(everyField(section)).toEqual(everyField(optedIn()));
      expect(warn.mock.calls).toEqual([[TOGETHER]]);
    },
  );

  it('does not blame the variables for a problem the section already had', () => {
    const section = optedIn();
    section.RESOURCE_DETECTORS = ['nope'];

    apply({ OTEL_SERVICE_NAME: 'billing' }, section);

    expect(section.SERVICE_NAME).toBe('billing');
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(['true', 'TRUE', 'True'])('disables telemetry for OTEL_SDK_DISABLED=%s even when it was enabled in code', (raw) => {
    const section = optedIn();
    section.IS_ENABLED = true;

    apply({ OTEL_SDK_DISABLED: raw }, section);

    expect(section.IS_ENABLED).toBe(false);
  });

  it.each(['false', '1', 'yes'])('leaves telemetry enabled for OTEL_SDK_DISABLED=%s', (raw) => {
    const section = optedIn();
    section.IS_ENABLED = true;

    apply({ OTEL_SDK_DISABLED: raw }, section);

    expect(section.IS_ENABLED).toBe(true);
  });

  it('still honours OTEL_SDK_DISABLED when the other variables are ignored together', () => {
    const section = optedIn();
    section.IS_ENABLED = true;

    apply({ OTEL_SDK_DISABLED: 'true', OTEL_EXPORTER_OTLP_CLIENT_KEY: '/tls/c.key' }, section);

    expect(section.IS_ENABLED).toBe(false);
    expect(warn.mock.calls).toEqual([[TOGETHER]]);
  });

  it('leaves OTEL_RESOURCE_ATTRIBUTES to the SDK resource', () => {
    expect(apply({ OTEL_RESOURCE_ATTRIBUTES: 'team=core,tier=1' }).RESOURCE_ATTRIBUTES).toEqual({});
  });

  it('does nothing the second time, even with a different environment', () => {
    const section = apply({ OTEL_SERVICE_NAME: 'first' });
    section.IS_ENABLED = true;

    apply({ OTEL_SERVICE_NAME: 'second', OTEL_EXPORTER_OTLP_TIMEOUT: '5000', OTEL_SDK_DISABLED: 'true' }, section);

    expect(section.SERVICE_NAME).toBe('first');
    expect(section.TIMEOUT).toBe(10);
    expect(section.IS_ENABLED).toBe(true);
  });

  it.each([
    ['OTEL_BSP', 'SPAN'],
    ['OTEL_BLRP', 'LOG'],
  ])('shrinks the untouched batch size to the queue size from %s_MAX_QUEUE_SIZE', (variable, kind) => {
    const section = apply({ [`${variable}_MAX_QUEUE_SIZE`]: '100' });

    expect(valueOf(section, `${kind}_BATCH_MAX_QUEUE_SIZE`)).toBe(100);
    expect(valueOf(section, `${kind}_BATCH_MAX_EXPORT_BATCH_SIZE`)).toBe(100);
    expect(section.validate()).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['OTEL_BSP', 'SPAN'],
    ['OTEL_BLRP', 'LOG'],
  ])('ignores every variable when the %s batch size exceeds the %s queue size', (variable, kind) => {
    const section = apply({
      [`${variable}_MAX_QUEUE_SIZE`]: '100',
      [`${variable}_MAX_EXPORT_BATCH_SIZE`]: '200',
      OTEL_SERVICE_NAME: 'billing',
    });

    expect(valueOf(section, `${kind}_BATCH_MAX_QUEUE_SIZE`)).toBe(4096);
    expect(valueOf(section, `${kind}_BATCH_MAX_EXPORT_BATCH_SIZE`)).toBe(512);
    expect(section.SERVICE_NAME).toBe('');
    expect(warn.mock.calls).toEqual([[TOGETHER]]);
  });

  it('keeps a batch size written in code and leaves the mismatch to the validation', () => {
    const section = optedIn();
    section.SPAN_BATCH_MAX_QUEUE_SIZE = 100;
    section.SPAN_BATCH_MAX_EXPORT_BATCH_SIZE = 1000;

    apply({}, section);

    expect(section.SPAN_BATCH_MAX_EXPORT_BATCH_SIZE).toBe(1000);
    expect(section.validate()).toEqual(['OTEL__SPAN_BATCH_MAX_EXPORT_BATCH_SIZE must not exceed OTEL__SPAN_BATCH_MAX_QUEUE_SIZE']);
  });

  it('shrinks the default batch size to a queue size lowered in code', () => {
    const section = optedIn();
    section.LOG_BATCH_MAX_QUEUE_SIZE = 100;

    apply({}, section);

    expect(section.LOG_BATCH_MAX_EXPORT_BATCH_SIZE).toBe(100);
    expect(section.validate()).toEqual([]);
  });
});
