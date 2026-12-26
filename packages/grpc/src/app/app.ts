import { ConfigurationError, readyConfig, useApplicationLogger } from '@archinest/core';
import type { BaseConfig } from '@archinest/core';
import type { DynamicModule, INestMicroservice, NestInterceptor, Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { MicroserviceOptions } from '@nestjs/microservices';
import { GrpcExceptionFilter } from '../errors/exception.filter.js';
import type { GrpcExceptionFilterOptions } from '../errors/exception.filter.js';
import { grpcServerMetricsInterceptor } from '../interceptors/metrics.interceptor.js';
import type { GrpcMetricsOptions } from '../interceptors/metrics.interceptor.js';
import { GrpcRateLimitGuard } from '../rate-limit/guard.js';
import type { GrpcRateLimitOptions } from '../rate-limit/guard.js';
import { redisRateLimitStore } from '../rate-limit/store.js';
import type { RateLimitStore } from '../rate-limit/store.js';
import { grpcServerOptions } from './options.js';
import type { GrpcServerSetup } from './options.js';

export interface CreateGrpcAppOptions extends GrpcServerSetup {
  interceptors?: readonly NestInterceptor[];
  errors?: GrpcExceptionFilterOptions;
  rateLimit?: Omit<GrpcRateLimitOptions, 'config' | 'serveHost' | 'auth' | 'store'> & { store?: RateLimitStore };
  metrics?: GrpcMetricsOptions;
  logger?: false;
}

interface RateLimiting {
  guard: GrpcRateLimitGuard;
  close?: () => Promise<void>;
}

async function redisStore(config: BaseConfig): Promise<{ store: RateLimitStore; close: () => Promise<void> }> {
  const { RedisAdapter } = await import('@archinest/redis').catch((error: unknown) => {
    throw new ConfigurationError({ operation: 'grpc_rate_limit', reason: 'redis_package_missing' }, { cause: error });
  });
  const redis = new RedisAdapter(config.REDIS);
  return { store: redisRateLimitStore(redis), close: () => redis.close() };
}

async function rateLimiting(config: BaseConfig, options: CreateGrpcAppOptions): Promise<RateLimiting | undefined> {
  if (!config.GRPC_RATE_LIMIT.IS_ENABLED) return undefined;
  const custom = options.rateLimit?.store;
  const { store, close } = custom === undefined ? await redisStore(config) : { store: custom, close: undefined };
  const guard = new GrpcRateLimitGuard({
    ...options.rateLimit,
    store,
    config: config.GRPC_RATE_LIMIT,
    serveHost: config.GRPC.SERVE_HOST,
    auth: config.AUTH,
  });
  return { guard, ...(close === undefined ? {} : { close }) };
}

class GrpcAppModule {}

function closedOnShutdown(module: Type<unknown>, close: (() => Promise<void>) | undefined): Type<unknown> | DynamicModule {
  if (close === undefined) return module;
  return { module: GrpcAppModule, imports: [module], providers: [{ provide: GrpcAppModule, useValue: { onApplicationShutdown: close } }] };
}

export async function createGrpcApp(
  module: Type<unknown>,
  config: BaseConfig | undefined,
  options: CreateGrpcAppOptions,
): Promise<INestMicroservice> {
  const settings = await readyConfig(config);
  const limit = await rateLimiting(settings, options);
  const serverInterceptors = [
    ...(settings.OTEL.IS_ENABLED && settings.OTEL.METRICS_ENABLED
      ? [grpcServerMetricsInterceptor({ durationBuckets: settings.OTEL.METRICS_DURATION_BUCKETS_S.map(Number), ...options.metrics })]
      : []),
    ...(options.serverInterceptors ?? []),
  ];
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(closedOnShutdown(module, limit?.close), {
    ...grpcServerOptions({ ...options, serverInterceptors }, settings.GRPC),
    bufferLogs: true,
    ...(options.logger === false ? { logger: false } : {}),
  });
  if (options.logger === false) app.flushLogs();
  else useApplicationLogger(app);
  app.useGlobalFilters(new GrpcExceptionFilter({ language: settings.LANGUAGE, ...options.errors }));
  if (limit !== undefined) app.useGlobalGuards(limit.guard);
  if (options.interceptors !== undefined) app.useGlobalInterceptors(...options.interceptors);
  return app;
}
