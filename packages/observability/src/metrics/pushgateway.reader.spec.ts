import { createServer } from 'node:http';
import { hostname } from 'node:os';
import type { AddressInfo } from 'node:net';
import { OtelConfigSection, OtelPushgatewayConfigSection } from '@archinest/core';
import { Logger } from '@nestjs/common';
import { MeterProvider } from '@opentelemetry/sdk-metrics';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PushgatewayMetricReader, pushgatewayGroupUrl } from './pushgateway.reader.js';

function config(patch: Partial<OtelPushgatewayConfigSection> = {}): OtelConfigSection {
  const pushgateway = Object.assign(new OtelPushgatewayConfigSection(), { URL: 'http://gateway:9091/' }, patch);
  return Object.assign(new OtelConfigSection(), { SERVICE_NAME: 'svc', PUSHGATEWAY: pushgateway });
}

const closers: (() => void)[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const close of closers.splice(0)) close();
});

async function gateway(): Promise<{ url: string; requests: { method: string; path: string; body: string }[] }> {
  const requests: { method: string; path: string; body: string }[] = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => (body += chunk.toString()));
    request.on('end', () => {
      requests.push({ method: request.method ?? '', path: request.url ?? '', body });
      response.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  closers.push(() => server.close());
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests };
}

describe('pushgatewayGroupUrl', () => {
  it('defaults the job to the service name and adds an instance label', () => {
    expect(pushgatewayGroupUrl(config({ GROUPING_KEY: { instance: 'a' } }))).toBe(
      'http://gateway:9091/metrics/job/svc/instance/a',
    );
    expect(pushgatewayGroupUrl(config({}))).toMatch(/\/job\/svc\/instance\/.+/);
  });

  it('labels the instance with the pod name when there is one', () => {
    vi.stubEnv('POD_NAME', 'pod-7');
    vi.stubEnv('HOSTNAME', 'box');

    expect(pushgatewayGroupUrl(config())).toBe('http://gateway:9091/metrics/job/svc/instance/pod-7');
  });

  it('falls back to HOSTNAME without a pod name', () => {
    vi.stubEnv('POD_NAME', '');
    vi.stubEnv('HOSTNAME', 'box');

    expect(pushgatewayGroupUrl(config())).toBe('http://gateway:9091/metrics/job/svc/instance/box');
  });

  it('falls back to the machine host name without either variable', () => {
    vi.stubEnv('POD_NAME', undefined);
    vi.stubEnv('HOSTNAME', undefined);

    expect(pushgatewayGroupUrl(config())).toBe(
      `http://gateway:9091/metrics/job/svc/instance/${encodeURIComponent(hostname())}`,
    );
  });

  it('prefers an instance given in the grouping key', () => {
    vi.stubEnv('POD_NAME', 'pod-7');
    vi.stubEnv('HOSTNAME', 'box');

    expect(pushgatewayGroupUrl(config({ GROUPING_KEY: { instance: 'chosen' } }))).toBe(
      'http://gateway:9091/metrics/job/svc/instance/chosen',
    );
  });

  it('encodes values that hold a slash', () => {
    expect(pushgatewayGroupUrl(config({ JOB: 'a/b', GROUPING_KEY: { instance: 'x' } }))).toContain(
      '/job@base64/YS9i/',
    );
  });
});

describe('PushgatewayMetricReader', () => {
  it('pushes the recorded metrics and deletes the group on shutdown', async () => {
    const { url, requests } = await gateway();
    const reader = new PushgatewayMetricReader(
      config({ URL: url, GROUPING_KEY: { instance: 'bdd' } }),
    );
    const provider = new MeterProvider({ readers: [reader] });
    provider.getMeter('spec').createCounter('jobs.done').add(2);

    await provider.forceFlush();
    await provider.shutdown();

    const pushed = requests.find((request) => request.method === 'PUT' && request.body.includes('jobs_done'));
    expect(pushed?.path).toBe('/metrics/job/svc/instance/bdd');
    expect(requests.at(-1)?.method).toBe('DELETE');
  });

  it('pushes once more instead of deleting when the group is kept', async () => {
    const { url, requests } = await gateway();
    const provider = new MeterProvider({
      readers: [new PushgatewayMetricReader(config({ URL: url, DELETE_ON_SHUTDOWN: false }))],
    });

    await provider.shutdown();

    expect(requests.at(-1)?.method).toBe('PUT');
  });

  it('never pushes after the group was deleted', async () => {
    const { url, requests } = await gateway();
    const provider = new MeterProvider({ readers: [new PushgatewayMetricReader(config({ URL: url }))] });

    await provider.shutdown();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(requests.map((request) => request.method)).toEqual(['DELETE']);
  });
});

describe('PushgatewayMetricReader wire format and failures', () => {
  it('ends the body with a newline even before any metric exists', async () => {
    const { url, requests } = await gateway();
    const reader = new PushgatewayMetricReader(config({ URL: url }));
    const provider = new MeterProvider({ readers: [reader] });

    await provider.forceFlush();

    const bodies = requests.filter((request) => request.method === 'PUT').map((request) => request.body);
    expect(bodies.length).toBeGreaterThan(0);
    expect(bodies.every((body) => body.endsWith('\n'))).toBe(true);
    await provider.shutdown();
  });

  it('warns once for a run of failed pushes', async () => {
    const warnings: unknown[] = [];
    const spy = vi.spyOn(Logger.prototype, 'warn').mockImplementation((message: unknown) => void warnings.push(message));
    const reader = new PushgatewayMetricReader(config({ URL: 'http://127.0.0.1:1' }));
    const provider = new MeterProvider({ readers: [reader] });

    await provider.forceFlush();
    await provider.forceFlush();
    await provider.shutdown();

    expect(warnings).toHaveLength(1);
    spy.mockRestore();
  });
});
