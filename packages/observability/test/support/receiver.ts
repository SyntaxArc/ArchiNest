import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingHttpHeaders, IncomingMessage, Server, ServerResponse } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import type { TLSSocket } from 'node:tls';
import { gunzipSync } from 'node:zlib';

export interface ReceivedRequest {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: Buffer;
  wireBytes: number;
  clientName: string | undefined;
}

export interface MutualTls {
  ca: string;
  key: string;
  certificate: string;
}

function clientName(request: IncomingMessage): string | undefined {
  const socket = request.socket as Partial<TLSSocket>;
  const name = socket.getPeerCertificate?.().subject?.CN;
  return Array.isArray(name) ? name[0] : name;
}

export class OtlpReceiver {
  readonly requests: ReceivedRequest[] = [];
  private server: Server | undefined;
  private scheme = 'http';
  port = 0;

  async start(tls?: MutualTls): Promise<void> {
    const receive = (request: IncomingMessage, response: ServerResponse): void => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const sent = Buffer.concat(chunks);
        const body = request.headers['content-encoding'] === 'gzip' ? gunzipSync(sent) : sent;
        this.requests.push({
          method: request.method ?? '',
          url: request.url ?? '',
          headers: request.headers,
          body,
          wireBytes: sent.length,
          clientName: clientName(request),
        });
        response.setHeader('content-type', 'application/json');
        response.end('{}');
      });
    };
    if (tls === undefined) {
      this.server = createServer(receive);
    } else {
      this.scheme = 'https';
      this.server = createSecureServer(
        {
          ca: readFileSync(tls.ca),
          key: readFileSync(tls.key),
          cert: readFileSync(tls.certificate),
          requestCert: true,
          rejectUnauthorized: true,
        },
        receive,
      );
    }
    await new Promise<void>((resolve) => this.server?.listen(0, '127.0.0.1', resolve));
    this.port = (this.server.address() as { port: number }).port;
  }

  async stop(): Promise<void> {
    const server = this.server;
    if (server === undefined) return;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  get origin(): string {
    return `${this.scheme}://${this.scheme === 'https' ? 'localhost' : '127.0.0.1'}:${this.port}`;
  }

  to(path: string): ReceivedRequest[] {
    return this.requests.filter((request) => request.url.endsWith(path));
  }

  json(path: string): unknown[] {
    return this.to(path).map((request) => JSON.parse(request.body.toString('utf8')) as unknown);
  }

  async waitFor(path: string, timeoutMs = 10000): Promise<ReceivedRequest[]> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const found = this.to(path);
      if (found.length > 0) return found;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`no request reached ${path} within ${timeoutMs}ms; saw ${this.requests.map((r) => r.url).join(', ')}`);
  }
}

interface OtlpAttribute {
  key: string;
  value: { stringValue?: string; intValue?: string | number; boolValue?: boolean; doubleValue?: number };
}

export type AttributeValue = string | number | boolean | undefined;

export interface OtlpSpan {
  name: string;
  kind?: number;
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  attributes?: OtlpAttribute[];
  status?: { code?: number; message?: string };
  events?: Array<{ name: string }>;
}

export interface MetricPoint {
  attributes: Record<string, AttributeValue>;
  value: number | undefined;
  count: number | undefined;
}

export interface LogRecord {
  body: string | undefined;
  severityText: string | undefined;
  traceId: string | undefined;
  spanId: string | undefined;
  attributes: Record<string, AttributeValue>;
}

interface OtlpMetricPoint {
  attributes?: OtlpAttribute[];
  asInt?: string | number;
  asDouble?: number;
  count?: string | number;
}

interface OtlpMetricsPayload {
  resourceMetrics?: Array<{
    scopeMetrics?: Array<{
      metrics?: Array<{
        name: string;
        sum?: { dataPoints?: OtlpMetricPoint[] };
        gauge?: { dataPoints?: OtlpMetricPoint[] };
        histogram?: { dataPoints?: OtlpMetricPoint[] };
      }>;
    }>;
  }>;
}

interface OtlpLogsPayload {
  resourceLogs?: Array<{
    scopeLogs?: Array<{
      logRecords?: Array<{
        body?: { stringValue?: string };
        severityText?: string;
        traceId?: string;
        spanId?: string;
        attributes?: OtlpAttribute[];
      }>;
    }>;
  }>;
}

export interface OtlpTracesPayload {
  resourceSpans: Array<{
    resource: { attributes: OtlpAttribute[] };
    scopeSpans: Array<{ scope: { name: string }; spans: OtlpSpan[] }>;
  }>;
}

export function spansOf(payloads: unknown[]): OtlpSpan[] {
  return (payloads as OtlpTracesPayload[]).flatMap((payload) =>
    payload.resourceSpans.flatMap((resource) => resource.scopeSpans.flatMap((scope) => scope.spans)),
  );
}

export function resourceAttribute(payload: unknown, key: string): string | undefined {
  const attributes = (payload as OtlpTracesPayload).resourceSpans[0]?.resource.attributes ?? [];
  return attributes.find((attribute) => attribute.key === key)?.value.stringValue;
}

export function spanAttribute(span: OtlpSpan, key: string): string | number | boolean | undefined {
  const value = span.attributes?.find((attribute) => attribute.key === key)?.value;
  return value?.stringValue ?? value?.intValue ?? value?.boolValue;
}

function numeric(value: string | number | undefined): number | undefined {
  return value === undefined ? undefined : Number(value);
}

export function attributesOf(list: OtlpAttribute[] = []): Record<string, AttributeValue> {
  return Object.fromEntries(
    list.map(({ key, value }) => [key, value.stringValue ?? numeric(value.intValue) ?? value.boolValue ?? value.doubleValue]),
  );
}

export function resourceAttributes(payload: unknown): Record<string, AttributeValue> {
  return attributesOf((payload as OtlpTracesPayload).resourceSpans[0]?.resource.attributes);
}

export function metricPoints(payloads: unknown[], name: string): MetricPoint[] {
  const metrics = (payloads as OtlpMetricsPayload[]).flatMap((payload) =>
    (payload.resourceMetrics ?? []).flatMap((resource) => (resource.scopeMetrics ?? []).flatMap((scope) => scope.metrics ?? [])),
  );
  const latest = metrics.filter((metric) => metric.name === name).at(-1);
  const points = (latest?.histogram ?? latest?.sum ?? latest?.gauge)?.dataPoints ?? [];
  return points.map((point) => ({
    attributes: attributesOf(point.attributes),
    value: numeric(point.asInt) ?? point.asDouble,
    count: numeric(point.count),
  }));
}

export function logRecordsOf(payloads: unknown[]): LogRecord[] {
  return (payloads as OtlpLogsPayload[]).flatMap((payload) =>
    (payload.resourceLogs ?? []).flatMap((resource) =>
      (resource.scopeLogs ?? []).flatMap((scope) =>
        (scope.logRecords ?? []).map((record) => ({
          body: record.body?.stringValue,
          severityText: record.severityText,
          traceId: record.traceId === '' ? undefined : record.traceId,
          spanId: record.spanId === '' ? undefined : record.spanId,
          attributes: attributesOf(record.attributes),
        })),
      ),
    ),
  );
}
