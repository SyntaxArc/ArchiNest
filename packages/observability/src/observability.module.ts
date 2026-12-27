import { Global, Logger, Module, RequestMethod } from '@nestjs/common';
import type { DynamicModule, MiddlewareConsumer, ModuleMetadata, NestModule, Provider } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ClsModule } from 'nestjs-cls';
import { APPLICATION_LOGGER, GLOBAL_CONFIG, LogsExporter, applyStandardEnv, resolveConfig } from '@archinest/core';
import type { BaseConfig } from '@archinest/core';
import { RequestContext } from './context/request-context.js';
import { RequestContextMiddleware } from './context/request-context.middleware.js';
import { StructuredLogger, createStructuredLogger } from './logging/structured-logger.js';
import { HttpMetricsInterceptor } from './metrics/http-metrics.interceptor.js';
import { Metrics } from './metrics/metrics.js';
import { OBSERVABILITY_OPTIONS } from './nest/observability.tokens.js';
import type {
  ObservabilityModuleAsyncOptions,
  ObservabilityModuleFeatures,
  ObservabilityModuleForRootOptions,
  ObservabilityModuleOptions,
  ResolvedObservabilityOptions,
} from './nest/observability.options.js';
import { ObservabilityHealthIndicator } from './nest/observability.health.js';
import { ObservabilityService } from './nest/observability.service.js';
import { resolveService } from './sdk/building-blocks/resource.js';
import { isObservabilityStarted, startObservability } from './sdk/start.js';
import { TracingInterceptor } from './tracing/tracing.interceptor.js';

const MODULE_OPTIONS = Symbol('ARCHINEST_OBSERVABILITY_MODULE_OPTIONS');

const logger = new Logger('Observability');

function withConfig(options: ObservabilityModuleOptions, config?: BaseConfig): ResolvedObservabilityOptions {
  if (options.config !== undefined) return { ...options, config: applyStandardEnv(options.config) };
  const global = resolveConfig(config);
  return { ...options, config: global.OTEL, logging: options.logging ?? global.LOGGING };
}

function resolveOptions(options: ObservabilityModuleOptions, config?: BaseConfig): ResolvedObservabilityOptions {
  const resolved = withConfig(options, config);
  if (resolved.config.IS_ENABLED && resolved.startSdk !== false && !isObservabilityStarted()) {
    logger.warn(
      "OpenTelemetry SDK was not started before the application; starting it now. Modules imported earlier (http, pg, ioredis) are not instrumented. Import '@archinest/observability/register' first.",
    );
    startObservability(resolved.config);
  }
  return resolved;
}

function buildLogger(options: ResolvedObservabilityOptions): StructuredLogger {
  const { config, logging } = options;
  const service = resolveService(config);
  const base: Record<string, unknown> = { service: service.name };
  if (service.version !== undefined) base['version'] = service.version;
  if (service.environment !== undefined) base['environment'] = service.environment;
  return createStructuredLogger({
    ...(logging === undefined ? {} : { level: logging.LEVEL, json: logging.JSON }),
    redact: { fields: config.REDACT_FIELDS, censor: config.REDACT_CENSOR },
    base,
    ...(options.logDestination === undefined ? {} : { destination: options.logDestination }),
    otel: {
      enabled: config.IS_ENABLED && config.LOGS_ENABLED && config.LOGS_EXPORTER === LogsExporter.Otlp,
      level: config.LOGS_LEVEL,
    },
  });
}

function moduleMetadata(
  options: Provider,
  imports: NonNullable<DynamicModule['imports']>,
  features: ObservabilityModuleFeatures,
): Required<Pick<ModuleMetadata, 'imports' | 'providers' | 'exports'>> {
  const providers: Provider[] = [
    options,
    { provide: OBSERVABILITY_OPTIONS, useFactory: resolveOptions, inject: [MODULE_OPTIONS, GLOBAL_CONFIG] },
    RequestContext,
    RequestContextMiddleware,
    Metrics,
    ObservabilityService,
    ObservabilityHealthIndicator,
    { provide: StructuredLogger, useFactory: buildLogger, inject: [OBSERVABILITY_OPTIONS] },
    { provide: APPLICATION_LOGGER, useExisting: StructuredLogger },
  ];
  if (features.tracingInterceptor !== false) {
    providers.push(TracingInterceptor, { provide: APP_INTERCEPTOR, useExisting: TracingInterceptor });
  }
  if (features.httpMetricsInterceptor !== false) {
    providers.push(HttpMetricsInterceptor, { provide: APP_INTERCEPTOR, useExisting: HttpMetricsInterceptor });
  }
  return {
    imports: [...imports, ...(features.registerCls === false ? [] : [ClsModule.forRoot({ global: true })])],
    providers,
    exports: [
      OBSERVABILITY_OPTIONS,
      RequestContext,
      Metrics,
      ObservabilityService,
      ObservabilityHealthIndicator,
      StructuredLogger,
      APPLICATION_LOGGER,
    ],
  };
}

abstract class RequestContextRoutes implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes({ path: '{*path}', method: RequestMethod.ALL });
  }
}

@Module({})
class ConfiguredObservabilityModule extends RequestContextRoutes {}

@Global()
@Module(moduleMetadata({ provide: MODULE_OPTIONS, useValue: {} }, [], {}))
export class ObservabilityModule extends RequestContextRoutes {
  static forRoot(options: ObservabilityModuleForRootOptions = {}): DynamicModule {
    const { registerCls, tracingInterceptor, httpMetricsInterceptor, ...runtime } = options;
    return {
      module: ConfiguredObservabilityModule,
      global: true,
      ...moduleMetadata({ provide: MODULE_OPTIONS, useValue: runtime }, [], {
        registerCls,
        tracingInterceptor,
        httpMetricsInterceptor,
      }),
    };
  }

  static forRootAsync(options: ObservabilityModuleAsyncOptions): DynamicModule {
    const { imports, inject, useFactory, ...features } = options;
    return {
      module: ConfiguredObservabilityModule,
      global: true,
      ...moduleMetadata({ provide: MODULE_OPTIONS, useFactory, inject: inject ?? [] }, imports ?? [], features),
    };
  }
}
