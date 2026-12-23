import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { OtelConfigSection } from '@archinest/core';
import { MeterProvider } from '@opentelemetry/sdk-metrics';
import { afterEach, describe, expect, it } from 'vitest';
import { PushgatewayMetricReader, pushgatewayGroupUrl } from './pushgateway.reader.js';

function config(patch: Partial<OtelConfigSection>): OtelConfigSection {
  return Object.assign(new OtelConfigSection(), { SERVICE_NAME: 'svc', PUSHGATEWAY_URL: 'http://gateway:9091/' }, patch);
}

const closers: (() => void)[] = [];

afterEach(() => {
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
    expect(pushgatewayGroupUrl(config({ PUSHGATEWAY_GROUPING_KEY: ['instance=a'] }))).toBe(
      'http://gateway:9091/metrics/job/svc/instance/a',
    );
    expect(pushgatewayGroupUrl(config({}))).toMatch(/\/job\/svc\/instance\/.+/);
  });

  it('encodes values that hold a slash', () => {
    expect(pushgatewayGroupUrl(config({ PUSHGATEWAY_JOB: 'a/b', PUSHGATEWAY_GROUPING_KEY: ['instance=x'] }))).toContain(
      '/job@base64/YS9i/',
    );
  });
});

describe('PushgatewayMetricReader', () => {
  it('pushes the recorded metrics and deletes the group on shutdown', async () => {
    const { url, requests } = await gateway();
    const reader = new PushgatewayMetricReader(
      config({ PUSHGATEWAY_URL: url, PUSHGATEWAY_GROUPING_KEY: ['instance=bdd'] }),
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
      readers: [new PushgatewayMetricReader(config({ PUSHGATEWAY_URL: url, PUSHGATEWAY_DELETE_ON_SHUTDOWN: false }))],
    });

    await provider.shutdown();

    expect(requests.at(-1)?.method).toBe('PUT');
  });

  it('never pushes after the group was deleted', async () => {
    const { url, requests } = await gateway();
    const provider = new MeterProvider({ readers: [new PushgatewayMetricReader(config({ PUSHGATEWAY_URL: url }))] });

    await provider.shutdown();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(requests.map((request) => request.method)).toEqual(['DELETE']);
  });
});
