import { Module, RequestMethod } from '@nestjs/common';
import type { DynamicModule, MiddlewareConsumer, NestModule, Provider } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ClsModule } from 'nestjs-cls';
import { LogsExporter } from '@archinest/core';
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
} from './nest/observability.options.js';
import { ObservabilityHealthIndicator } from './nest/observability.health.js';
import { ObservabilityService } from './nest/observability.service.js';
import { resolveService } from './sdk/building-blocks/resource.js';
import { TracingInterceptor } from './tracing/tracing.interceptor.js';

function buildLogger(options: ObservabilityModuleOptions): StructuredLogger {
  const { config, logging, app } = options;
  const service = resolveService(config, app);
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

@Module({})
export class ObservabilityModule implements NestModule {
  static forRoot(options: ObservabilityModuleForRootOptions): DynamicModule {
    const { registerCls, tracingInterceptor, httpMetricsInterceptor, ...runtime } = options;
    return ObservabilityModule.assemble(
      { provide: OBSERVABILITY_OPTIONS, useValue: runtime },
      [],
      { registerCls, tracingInterceptor, httpMetricsInterceptor },
    );
  }

  static forRootAsync(options: ObservabilityModuleAsyncOptions): DynamicModule {
    const { imports, inject, useFactory, ...features } = options;
    return ObservabilityModule.assemble(
      { provide: OBSERVABILITY_OPTIONS, useFactory, inject: inject ?? [] },
      imports ?? [],
      features,
    );
  }

  private static assemble(
    optionsProvider: Provider,
    imports: NonNullable<DynamicModule['imports']>,
    features: ObservabilityModuleFeatures,
  ): DynamicModule {
    const providers: Provider[] = [
      optionsProvider,
      RequestContext,
      RequestContextMiddleware,
      Metrics,
      ObservabilityService,
      ObservabilityHealthIndicator,
      {
        provide: StructuredLogger,
        useFactory: buildLogger,
        inject: [OBSERVABILITY_OPTIONS],
      },
    ];
    const exported: DynamicModule['exports'] = [OBSERVABILITY_OPTIONS, RequestContext, Metrics, ObservabilityService, ObservabilityHealthIndicator, StructuredLogger];
    if (features.tracingInterceptor !== false) {
      providers.push(TracingInterceptor, { provide: APP_INTERCEPTOR, useExisting: TracingInterceptor });
    }
    if (features.httpMetricsInterceptor !== false) {
      providers.push(HttpMetricsInterceptor, { provide: APP_INTERCEPTOR, useExisting: HttpMetricsInterceptor });
    }
    return {
      module: ObservabilityModule,
      global: true,
      imports: [...imports, ...(features.registerCls === false ? [] : [ClsModule.forRoot({ global: true })])],
      providers,
      exports: exported,
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes({ path: '{*path}', method: RequestMethod.ALL });
  }
}
