import { Metadata } from '@grpc/grpc-js';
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
import { OtlpCompression, OtlpProtocol } from '../configs/observability.section.js';
import type { ObservabilityConfigSection } from '../configs/observability.section.js';
import type { OtlpTarget } from './otlp-targets.js';

interface ExporterOptions {
  url: string;
  timeoutMillis: number;
  compression: CompressionAlgorithm;
}

function baseOptions(target: OtlpTarget, config: ObservabilityConfigSection): ExporterOptions {
  return {
    url: target.url,
    timeoutMillis: config.OTLP_TIMEOUT_MS,
    compression: config.OTLP_COMPRESSION === OtlpCompression.Gzip ? CompressionAlgorithm.GZIP : CompressionAlgorithm.NONE,
  };
}

function grpcOptions(target: OtlpTarget, config: ObservabilityConfigSection): ExporterOptions & { metadata: Metadata } {
  const metadata = new Metadata();
  for (const [key, value] of Object.entries(target.headers)) metadata.set(key.toLowerCase(), value);
  return { ...baseOptions(target, config), metadata };
}

function httpOptions(target: OtlpTarget, config: ObservabilityConfigSection): ExporterOptions & { headers: Record<string, string> } {
  return { ...baseOptions(target, config), headers: target.headers };
}

export function createSpanExporter(target: OtlpTarget, config: ObservabilityConfigSection): SpanExporter {
  switch (target.protocol) {
    case OtlpProtocol.Grpc:
      return new GrpcTraceExporter(grpcOptions(target, config));
    case OtlpProtocol.HttpJson:
      return new HttpTraceExporter(httpOptions(target, config));
    case OtlpProtocol.HttpProtobuf:
      return new ProtoTraceExporter(httpOptions(target, config));
  }
}

export function createMetricExporter(target: OtlpTarget, config: ObservabilityConfigSection): PushMetricExporter {
  switch (target.protocol) {
    case OtlpProtocol.Grpc:
      return new GrpcMetricExporter(grpcOptions(target, config));
    case OtlpProtocol.HttpJson:
      return new HttpMetricExporter(httpOptions(target, config));
    case OtlpProtocol.HttpProtobuf:
      return new ProtoMetricExporter(httpOptions(target, config));
  }
}

export function createLogExporter(target: OtlpTarget, config: ObservabilityConfigSection): LogRecordExporter {
  switch (target.protocol) {
    case OtlpProtocol.Grpc:
      return new GrpcLogExporter(grpcOptions(target, config));
    case OtlpProtocol.HttpJson:
      return new HttpLogExporter(httpOptions(target, config));
    case OtlpProtocol.HttpProtobuf:
      return new ProtoLogExporter(httpOptions(target, config));
  }
}
