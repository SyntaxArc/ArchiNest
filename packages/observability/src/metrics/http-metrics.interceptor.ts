import { Inject, Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { Observable, finalize, tap } from 'rxjs';
import { OBSERVABILITY_OPTIONS } from '../nest/observability.tokens.js';
import type { ResolvedObservabilityOptions } from '../nest/observability.options.js';
import { compileExcludedUrls, isExcludedUrl } from '../sdk/building-blocks/instrumentations.js';
import { errorHttpStatus, errorType } from '../tracing/span-errors.js';
import { routeTemplate } from '../tracing/tracing.interceptor.js';
import { Metrics } from './metrics.js';
import type { HistogramMetric, UpDownCounterMetric } from './metrics.js';

export const DEFAULT_HTTP_METRIC_PREFIX = 'app.http.server';

interface MetricRequest {
  method?: string;
  url?: string;
  originalUrl?: string;
  route?: { path?: string };
  baseUrl?: string;
  routeOptions?: { url?: string };
}

interface MetricResponse {
  statusCode?: number;
}

@Injectable()
export class HttpMetricsInterceptor implements NestInterceptor {
  private readonly excluded: RegExp[];
  private readonly duration: HistogramMetric;
  private readonly active: UpDownCounterMetric;

  constructor(
    metrics: Metrics,
    @Inject(OBSERVABILITY_OPTIONS) options: ResolvedObservabilityOptions,
  ) {
    const prefix = options.httpMetricsPrefix ?? DEFAULT_HTTP_METRIC_PREFIX;
    this.excluded = compileExcludedUrls(options.config.EXCLUDED_URLS);
    this.duration = metrics.histogram(`${prefix}.request.duration`, {
      unit: 's',
      description: 'Duration of HTTP server requests handled by Nest',
    });
    this.active = metrics.upDownCounter(`${prefix}.active_requests`, {
      unit: '{request}',
      description: 'HTTP server requests currently in flight',
    });
  }

  intercept(executionContext: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (executionContext.getType() !== 'http') return next.handle();
    const http = executionContext.switchToHttp();
    const request = http.getRequest<MetricRequest>();
    if (isExcludedUrl(request.originalUrl ?? request.url, this.excluded)) return next.handle();
    const response = http.getResponse<MetricResponse>();
    const method = request.method ?? 'UNKNOWN';
    this.active.increment({ 'http.request.method': method });
    const stop = this.duration.startTimer();
    let finished = false;
    const finish = (status: number, error?: unknown): void => {
      if (finished) return;
      finished = true;
      this.active.decrement({ 'http.request.method': method });
      const attributes: Record<string, string | number> = {
        'http.request.method': method,
        'http.response.status_code': status,
      };
      const route = routeTemplate(request);
      if (route !== undefined) attributes['http.route'] = route;
      if (error !== undefined) attributes['error.type'] = errorType(error);
      else if (status >= 500) attributes['error.type'] = String(status);
      stop(attributes);
    };
    return next.handle().pipe(
      tap({
        complete: () => finish(response.statusCode ?? 200),
        error: (error: unknown) => finish(errorHttpStatus(error) ?? 500, error),
      }),
      finalize(() => finish(response.statusCode ?? 499)),
    );
  }
}
