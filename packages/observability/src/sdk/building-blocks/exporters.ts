import { readFileSync } from 'node:fs';
import type { AgentOptions } from 'node:https';
import { Metadata, credentials } from '@grpc/grpc-js';
import type { ChannelCredentials } from '@grpc/grpc-js';
import { OTLPLogExporter as GrpcLogExporter } from '@opentelemetry/exporter-logs-otlp-grpc';
import { OTLPLogExporter as HttpLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { OTLPLogExporter as ProtoLogExporter } from '@opentelemetry/exporter-logs-otlp-proto';
import { OTLPMetricExporter as GrpcMetricExporter } from '@opentelemetry/exporter-metrics-otlp-grpc';
import { OTLPMetricExporter as HttpMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPMetricExporter as ProtoMetricExporter } from '@opentelemetry/exporter-metrics-otlp-proto';
import { OTLPTraceExporter as GrpcTraceExporter } from '@opentelemetry/exporter-trace-otlp-grpc';
import { OTLPTraceExporter as HttpTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { OTLPTraceExporter as ProtoTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { CompressionAlgorithm } from '@opentelemetry/otlp-exporter-base';
import type { LogRecordExporter } from '@opentelemetry/sdk-logs';
import type { PushMetricExporter } from '@opentelemetry/sdk-metrics';
import type { SpanExporter } from '@opentelemetry/sdk-trace';
import { OtlpCompression, OtlpProtocol } from '@archinest/core';
import type { OtelConfigSection } from '@archinest/core';
import { withoutExporterHeaders } from '../environment.js';
import { SIGNAL_PREFIXES } from './otlp-targets.js';
import type { OtlpTarget } from './otlp-targets.js';

interface ExporterOptions {
  url: string;
  timeoutMillis: number;
  compression: CompressionAlgorithm;
}

interface TlsFiles {
  ca: Buffer | undefined;
  cert: Buffer | undefined;
  key: Buffer | undefined;
}

function baseOptions(target: OtlpTarget, config: OtelConfigSection): ExporterOptions {
  return {
    url: target.url,
    timeoutMillis: Math.round(config.TIMEOUT * 1000),
    compression: config.OTLP_COMPRESSION === OtlpCompression.Gzip ? CompressionAlgorithm.GZIP : CompressionAlgorithm.NONE,
  };
}

function readPem(path: string): Buffer | undefined {
  return path === '' ? undefined : readFileSync(path);
}

function tlsFiles(target: OtlpTarget, config: OtelConfigSection): TlsFiles {
  const prefix = SIGNAL_PREFIXES[target.signal];
  const path = (name: 'CERTIFICATE' | 'CLIENT_CERTIFICATE' | 'CLIENT_KEY'): string =>
    config[`${prefix}_${name}`] || config[`OTLP_${name}`];
  return { ca: readPem(path('CERTIFICATE')), cert: readPem(path('CLIENT_CERTIFICATE')), key: readPem(path('CLIENT_KEY')) };
}

function grpcCredentials(target: OtlpTarget, config: OtelConfigSection): ChannelCredentials {
  const insecure = config[`${SIGNAL_PREFIXES[target.signal]}_INSECURE`] ?? config.OTLP_INSECURE ?? !target.url.startsWith('https:');
  if (insecure) return credentials.createInsecure();
  const { ca, cert, key } = tlsFiles(target, config);
  return credentials.createSsl(ca ?? null, key ?? null, cert ?? null);
}

function grpcOptions(target: OtlpTarget, config: OtelConfigSection): ExporterOptions & { metadata: Metadata; credentials: ChannelCredentials } {
  const metadata = new Metadata();
  for (const [key, value] of Object.entries(target.headers)) metadata.set(key.toLowerCase(), value);
  return { ...baseOptions(target, config), metadata, credentials: grpcCredentials(target, config) };
}

function httpOptions(
  target: OtlpTarget,
  config: OtelConfigSection,
): ExporterOptions & { headers: Record<string, string>; httpAgentOptions: AgentOptions } {
  const files = tlsFiles(target, config);
  const agent = Object.fromEntries(Object.entries(files).filter(([, value]) => value !== undefined));
  return { ...baseOptions(target, config), headers: target.headers, httpAgentOptions: { keepAlive: true, ...agent } };
}

export function createSpanExporter(target: OtlpTarget, config: OtelConfigSection): SpanExporter {
  return withoutExporterHeaders(() => {
    switch (target.protocol) {
      case OtlpProtocol.Grpc:
        return new GrpcTraceExporter(grpcOptions(target, config));
      case OtlpProtocol.HttpJson:
        return new HttpTraceExporter(httpOptions(target, config));
      case OtlpProtocol.HttpProtobuf:
        return new ProtoTraceExporter(httpOptions(target, config));
    }
  });
}

export function createMetricExporter(target: OtlpTarget, config: OtelConfigSection): PushMetricExporter {
  return withoutExporterHeaders(() => {
    switch (target.protocol) {
      case OtlpProtocol.Grpc:
        return new GrpcMetricExporter(grpcOptions(target, config));
      case OtlpProtocol.HttpJson:
        return new HttpMetricExporter(httpOptions(target, config));
      case OtlpProtocol.HttpProtobuf:
        return new ProtoMetricExporter(httpOptions(target, config));
    }
  });
}

export function createLogExporter(target: OtlpTarget, config: OtelConfigSection): LogRecordExporter {
  return withoutExporterHeaders(() => {
    switch (target.protocol) {
      case OtlpProtocol.Grpc:
        return new GrpcLogExporter(grpcOptions(target, config));
      case OtlpProtocol.HttpJson:
        return new HttpLogExporter(httpOptions(target, config));
      case OtlpProtocol.HttpProtobuf:
        return new ProtoLogExporter(httpOptions(target, config));
    }
  });
}
