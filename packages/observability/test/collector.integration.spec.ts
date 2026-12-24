import 'reflect-metadata';
import { existsSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { trace } from '@opentelemetry/api';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { LogsExporter, OtelConfigSection, OtlpProtocol } from '@archinest/core';
import { otelCollector } from '../../../test-support/index.js';
import { Metrics, TraceSpan, createStructuredLogger, shutdownObservability, startObservability } from '../src/index.js';

const collector = await otelCollector();
const grpcEndpoint = collector?.value.grpcEndpoint;
const httpEndpoint = collector?.value.httpEndpoint;
const outputDir = collector?.value.outputDirectory;
const enabled = collector !== undefined;
const silent = new Writable({ write: (_chunk, _encoding, callback) => callback() });

class Worker {
  @TraceSpan({ name: 'collector.work' })
  async work(): Promise<void> {
    await Promise.resolve();
    trace.getTracer('it').startSpan('collector.child').end();
  }
}

async function eventually(read: () => string, needle: string, timeoutMs = 15000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let content = '';
  while (Date.now() < deadline) {
    content = read();
    if (content.includes(needle)) return content;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`collector output never contained ${needle}`);
}

function readSignal(signal: 'traces' | 'metrics' | 'logs'): string {
  const file = join(outputDir ?? '', `${signal}.jsonl`);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

afterEach(async () => {
  await shutdownObservability();
});

afterAll(async () => {
  await collector?.stop();
});

describe.skipIf(!enabled)('OpenTelemetry Collector', () => {
  it.each([
    [OtlpProtocol.Grpc, grpcEndpoint],
    [OtlpProtocol.HttpProtobuf, httpEndpoint],
    [OtlpProtocol.HttpJson, httpEndpoint],
  ])('receives traces, metrics and logs over %s', async (protocol, endpoint) => {
    const service = `archinest-it-${randomUUID()}`;
    const config = Object.assign(new OtelConfigSection(), {
      IS_ENABLED: true,
      SERVICE_NAME: service,
      PROTOCOL: protocol,
      OTLP_ENDPOINT: endpoint,
      TRACES_SAMPLER: 'always_on',
      LOGS_EXPORTER: LogsExporter.Otlp,
      INSTRUMENTATIONS: [],
    });
    startObservability(config);

    await new Worker().work();
    new Metrics({ config }).counter('it.counter').add(3, { protocol });
    createStructuredLogger({ otel: { enabled: true }, destination: silent }).warn('collector log line', { protocol });
    await shutdownObservability();

    const traces = await eventually(() => readSignal('traces'), service);
    expect(traces).toContain('collector.work');
    expect(traces).toContain('collector.child');
    const metrics = await eventually(() => readSignal('metrics'), service);
    expect(metrics).toContain('it.counter');
    const logs = await eventually(() => readSignal('logs'), service);
    expect(logs).toContain('collector log line');
  });
});
