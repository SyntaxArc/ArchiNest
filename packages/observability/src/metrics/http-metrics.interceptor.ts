import { Inject, Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { Observable, finalize, tap } from 'rxjs';
import { OBSERVABILITY_OPTIONS } from '../nest/observability.tokens.js';
import type { ResolvedObservabilityOptions } from '../nest/observability.options.js';
import { compileExcludedUrls, isExcludedUrl } from '../sdk/building-blocks/instrumentations.js';
import { CLIENT_ERROR_THRESHOLD, errorHttpStatus, errorType } from '../tracing/span-errors.js';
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

interface SentResponse {
  statusCode?: number;
  writableEnded?: boolean;
  destroyed?: boolean;
  once?: (event: 'close', listener: () => void) => unknown;
}

interface MetricResponse extends SentResponse {
  raw?: SentResponse;
}

const SUCCESS_LIMIT = 400;

function whenSent(response: SentResponse, fallback: number, report: (status: number) => void): void {
  if (typeof response.once !== 'function') {
    report(fallback);
    return;
  }
  if (response.writableEnded === true || response.destroyed === true) {
    report(response.statusCode ?? fallback);
    return;
  }
  response.once('close', () => report(response.statusCode ?? fallback));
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
    const sent = response.raw ?? response;
    const method = request.method ?? 'UNKNOWN';
    this.active.increment({ 'http.request.method': method });
    const stop = this.duration.startTimer();
    let finished = false;
    let failed = false;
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
      if (status >= CLIENT_ERROR_THRESHOLD) attributes['error.type'] = error === undefined ? String(status) : errorType(error);
      else if (error !== undefined && status < SUCCESS_LIMIT) attributes['error.type'] = errorType(error);
      stop(attributes);
    };
    return next.handle().pipe(
      tap({
        complete: () => finish(response.statusCode ?? 200),
        error: (error: unknown) => {
          failed = true;
          whenSent(sent, errorHttpStatus(error) ?? 500, (status) => finish(status, error));
        },
      }),
      finalize(() => {
        if (!failed) finish(response.statusCode ?? 499);
      }),
    );
  }
}
