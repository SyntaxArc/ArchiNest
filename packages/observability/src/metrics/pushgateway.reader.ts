import { hostname } from 'node:os';
import { Logger } from '@nestjs/common';
import { diag } from '@opentelemetry/api';
import { PrometheusSerializer } from '@opentelemetry/exporter-prometheus';
import { MetricReader } from '@opentelemetry/sdk-metrics';
import type { OtelConfigSection } from '@archinest/core';

function groupingLabels(config: OtelConfigSection): Map<string, string> {
  const labels = new Map(
    config.PUSHGATEWAY_GROUPING_KEY.map((pair) => {
      const separator = pair.indexOf('=');
      return [pair.slice(0, separator).trim(), pair.slice(separator + 1).trim()] as const;
    }),
  );
  if (!labels.has('instance')) {
    labels.set('instance', hostname());
  }
  return labels;
}

function segment(name: string, value: string): string {
  if (value === '') return `${name}@base64/=`;
  return value.includes('/')
    ? `${name}@base64/${Buffer.from(value, 'utf8').toString('base64url')}`
    : `${name}/${encodeURIComponent(value)}`;
}

export function pushgatewayGroupUrl(config: OtelConfigSection): string {
  const job = (config.PUSHGATEWAY_JOB || config.SERVICE_NAME).trim() || 'archinest';
  const labels = [...groupingLabels(config)].map(([name, value]) => segment(name, value));
  return `${config.PUSHGATEWAY_URL.replace(/\/+$/, '')}/metrics/${[segment('job', job), ...labels].join('/')}`;
}

export class PushgatewayMetricReader extends MetricReader {
  private readonly serializer = new PrometheusSerializer('', false, undefined, true);
  private readonly url: string;
  private timer: NodeJS.Timeout | undefined;
  private first: NodeJS.Immediate | undefined;
  private inflight: Promise<void> = Promise.resolve();
  private readonly logger = new Logger('Pushgateway');
  private failing = false;

  constructor(private readonly config: OtelConfigSection) {
    super();
    this.url = pushgatewayGroupUrl(config);
  }

  protected override onInitialized(): void {
    this.first = setImmediate(() => void this.push());
    this.timer = setInterval(() => void this.push(), this.config.PUSHGATEWAY_INTERVAL_MS);
    this.timer.unref();
  }

  protected override async onForceFlush(): Promise<void> {
    await this.push();
  }

  protected override async onShutdown(): Promise<void> {
    clearImmediate(this.first);
    clearInterval(this.timer);
    await this.inflight;
    if (!this.config.PUSHGATEWAY_DELETE_ON_SHUTDOWN) {
      await this.push();
      return;
    }
    await this.send('DELETE');
  }

  private push(): Promise<void> {
    this.inflight = this.inflight.then(() => this.pushOnce());
    return this.inflight;
  }

  private async pushOnce(): Promise<void> {
    try {
      const { resourceMetrics } = await this.collect();
      await this.send('PUT', `${this.serializer.serialize(resourceMetrics).trimEnd()}\n`);
    } catch (error) {
      this.warn(error);
    }
  }

  private async send(method: 'PUT' | 'DELETE', body?: string): Promise<void> {
    try {
      const response = await fetch(this.url, {
        method,
        ...(body === undefined ? {} : { body, headers: { 'content-type': 'text/plain; version=0.0.4' } }),
        signal: AbortSignal.timeout(this.config.PUSHGATEWAY_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`Pushgateway answered ${response.status}: ${(await response.text()).slice(0, 200).trim()}`);
      this.failing = false;
    } catch (error) {
      this.warn(error);
    }
  }

  private warn(error: unknown): void {
    if (this.failing) return;
    this.failing = true;
    const message = `Failed to push metrics to Pushgateway: ${error instanceof Error ? error.message : String(error)}`;
    this.logger.warn(message);
    diag.warn(message);
  }
}
