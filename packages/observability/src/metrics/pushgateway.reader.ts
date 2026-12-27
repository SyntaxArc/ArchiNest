import { hostname } from 'node:os';
import { Logger } from '@nestjs/common';
import { diag } from '@opentelemetry/api';
import { PrometheusSerializer } from '@opentelemetry/exporter-prometheus';
import { MetricReader } from '@opentelemetry/sdk-metrics';
import type { OtelConfigSection } from '@archinest/core';
import { instanceName } from '../sdk/environment.js';

function groupingLabels(config: OtelConfigSection): Map<string, string> {
  const labels = new Map(Object.entries(config.PUSHGATEWAY.GROUPING_KEY));
  if (!labels.has('instance')) labels.set('instance', instanceName() ?? hostname());
  return labels;
}

function segment(name: string, value: string): string {
  if (value === '') return `${name}@base64/=`;
  return value.includes('/')
    ? `${name}@base64/${Buffer.from(value, 'utf8').toString('base64url')}`
    : `${name}/${encodeURIComponent(value)}`;
}

export function pushgatewayGroupUrl(config: OtelConfigSection): string {
  const job = (config.PUSHGATEWAY.JOB || config.SERVICE_NAME).trim() || 'archinest';
  const labels = [...groupingLabels(config)].map(([name, value]) => segment(name, value));
  return `${config.PUSHGATEWAY.URL.replace(/\/+$/, '')}/metrics/${[segment('job', job), ...labels].join('/')}`;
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
    this.timer = setInterval(() => void this.push(), this.config.PUSHGATEWAY.INTERVAL_SECONDS * 1000);
    this.timer.unref();
  }

  protected override async onForceFlush(): Promise<void> {
    await this.push();
  }

  protected override async onShutdown(): Promise<void> {
    clearImmediate(this.first);
    clearInterval(this.timer);
    await this.inflight;
    if (!this.config.PUSHGATEWAY.DELETE_ON_SHUTDOWN) {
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
        signal: AbortSignal.timeout(Math.round(this.config.PUSHGATEWAY.TIMEOUT_SECONDS * 1000)),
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
