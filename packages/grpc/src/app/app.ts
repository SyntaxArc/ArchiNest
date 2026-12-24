import { ConfigurationError, readyConfig } from '@archinest/core';
import type { BaseConfig } from '@archinest/core';
import { Logger } from '@nestjs/common';
import type { INestMicroservice, NestInterceptor, Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { MicroserviceOptions } from '@nestjs/microservices';
import { GrpcExceptionFilter } from '../errors/exception.filter.js';
import type { GrpcExceptionFilterOptions } from '../errors/exception.filter.js';
import { grpcServerMetricsInterceptor } from '../interceptors/metrics.interceptor.js';
import type { GrpcMetricsOptions } from '../interceptors/metrics.interceptor.js';
import { GrpcRateLimitGuard } from '../rate-limit/guard.js';
import type { GrpcRateLimitOptions } from '../rate-limit/guard.js';
import { grpcServerOptions } from './options.js';
import type { GrpcServerSetup } from './options.js';

export interface CreateGrpcAppOptions extends GrpcServerSetup {
  interceptors?: readonly NestInterceptor[];
  errors?: GrpcExceptionFilterOptions;
  rateLimit?: Omit<GrpcRateLimitOptions, 'config' | 'serveHost' | 'auth'>;
  metrics?: GrpcMetricsOptions;
  logger?: false;
}

function rateLimitGuard(config: BaseConfig, options: CreateGrpcAppOptions): GrpcRateLimitGuard | undefined {
  if (!config.GRPC_RATE_LIMIT.IS_ENABLED) return undefined;
  if (options.rateLimit === undefined) {
    if (config.GRPC_RATE_LIMIT.FAIL_CLOSED) {
      throw new ConfigurationError({ operation: 'grpc_rate_limit', reason: 'no_rate_limit_store' });
    }
    new Logger('createGrpcApp').error('gRPC rate limiting is enabled without a store; calls are not limited');
    return undefined;
  }
  return new GrpcRateLimitGuard({
    ...options.rateLimit,
    config: config.GRPC_RATE_LIMIT,
    serveHost: config.GRPC.SERVE_HOST,
    auth: config.AUTH,
  });
}

export async function createGrpcApp(
  module: Type<unknown>,
  config: BaseConfig | undefined,
  options: CreateGrpcAppOptions,
): Promise<INestMicroservice> {
  const settings = await readyConfig(config);
  const guard = rateLimitGuard(settings, options);
  const serverInterceptors = [
    ...(settings.OTEL.IS_ENABLED && settings.OTEL.METRICS_ENABLED
      ? [grpcServerMetricsInterceptor({ durationBuckets: settings.OTEL.METRICS_DURATION_BUCKETS_S.map(Number), ...options.metrics })]
      : []),
    ...(options.serverInterceptors ?? []),
  ];
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(module, {
    ...grpcServerOptions({ ...options, serverInterceptors }, settings.GRPC),
    ...(options.logger === false ? { logger: false } : {}),
  });
  app.useGlobalFilters(new GrpcExceptionFilter({ language: settings.LANGUAGE, ...options.errors }));
  if (guard !== undefined) app.useGlobalGuards(guard);
  if (options.interceptors !== undefined) app.useGlobalInterceptors(...options.interceptors);
  return app;
}
