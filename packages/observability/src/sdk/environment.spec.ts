import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { instanceName, withoutExporterHeaders } from './environment.js';

const HEADER_VARIABLES = [
  'OTEL_EXPORTER_OTLP_HEADERS',
  'OTEL_EXPORTER_OTLP_TRACES_HEADERS',
  'OTEL_EXPORTER_OTLP_METRICS_HEADERS',
  'OTEL_EXPORTER_OTLP_LOGS_HEADERS',
];

function headerVariables(): Array<string | undefined> {
  return HEADER_VARIABLES.map((name) => process.env[name]);
}

function present(): string[] {
  return HEADER_VARIABLES.filter((name) => name in process.env);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('withoutExporterHeaders', () => {
  beforeEach(() => {
    for (const name of HEADER_VARIABLES) vi.stubEnv(name, `key=${name}`);
  });

  it('hides every header variable while creating and restores each value', () => {
    const before = headerVariables();

    const during = withoutExporterHeaders(present);

    expect(during).toEqual([]);
    expect(headerVariables()).toEqual(before);
  });

  it('leaves a variable that was not set unset', () => {
    vi.stubEnv('OTEL_EXPORTER_OTLP_HEADERS', undefined);
    vi.stubEnv('OTEL_EXPORTER_OTLP_LOGS_HEADERS', undefined);

    withoutExporterHeaders(() => undefined);

    expect(present()).toEqual(['OTEL_EXPORTER_OTLP_TRACES_HEADERS', 'OTEL_EXPORTER_OTLP_METRICS_HEADERS']);
  });

  it('restores the variables when creating throws', () => {
    const before = headerVariables();

    expect(() =>
      withoutExporterHeaders(() => {
        throw new Error('no exporter');
      }),
    ).toThrow('no exporter');
    expect(headerVariables()).toEqual(before);
  });

  it('returns what create returns', () => {
    const created = {};

    expect(withoutExporterHeaders(() => created)).toBe(created);
  });
});

describe('instanceName', () => {
  it('prefers the pod name over the host name', () => {
    vi.stubEnv('POD_NAME', 'orders-7d9f');
    vi.stubEnv('HOSTNAME', 'node-1');

    expect(instanceName()).toBe('orders-7d9f');
  });

  it('uses the host name without a pod name', () => {
    vi.stubEnv('POD_NAME', undefined);
    vi.stubEnv('HOSTNAME', 'node-1');

    expect(instanceName()).toBe('node-1');
  });

  it.each([undefined, ''])('has no name when both variables are %j', (value) => {
    vi.stubEnv('POD_NAME', value);
    vi.stubEnv('HOSTNAME', value);

    expect(instanceName()).toBeUndefined();
  });
});
