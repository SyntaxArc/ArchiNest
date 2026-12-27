export enum OtlpProtocol {
  Grpc = 'grpc',
  HttpProtobuf = 'http/protobuf',
  HttpJson = 'http/json',
}

export enum OtlpCompression {
  None = 'none',
  Gzip = 'gzip',
}

export enum TracesSampler {
  AlwaysOn = 'always_on',
  AlwaysOff = 'always_off',
  TraceIdRatio = 'traceidratio',
  ParentBasedAlwaysOn = 'parentbased_always_on',
  ParentBasedAlwaysOff = 'parentbased_always_off',
  ParentBasedTraceIdRatio = 'parentbased_traceidratio',
}

export enum MetricsExporter {
  Otlp = 'otlp',
  Pull = 'pull',
  Pushgateway = 'pushgateway',
}

export enum LogsExporter {
  Console = 'console',
  Otlp = 'otlp',
}

export const PROPAGATOR_NAMES = ['tracecontext', 'baggage', 'b3', 'b3multi', 'none'] as const;
export const INSTRUMENTATION_NAMES = ['http', 'grpc', 'nestjs', 'pg', 'mysql2', 'ioredis', 'redis', 'undici', 'aws-sdk', 'cassandra-driver', 'kafka', 'typeorm', 'prisma'] as const;
export const RESOURCE_DETECTOR_NAMES = ['service_instance', 'host', 'os', 'process', 'env'] as const;
