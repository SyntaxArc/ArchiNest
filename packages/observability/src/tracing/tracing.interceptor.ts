import { Inject, Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { SpanKind, context, trace } from '@opentelemetry/api';
import type { Span } from '@opentelemetry/api';
import { RPCType, getRPCMetadata } from '@opentelemetry/core';
import { Observable } from 'rxjs';
import { RequestContext } from '../context/request-context.js';
import { OBSERVABILITY_OPTIONS } from '../nest/observability.tokens.js';
import type { ResolvedObservabilityOptions } from '../nest/observability.options.js';
import { compileExcludedUrls, isExcludedUrl } from '../sdk/building-blocks/instrumentations.js';
import { recordSpanError } from './span-errors.js';
import { TRACER_NAME } from './trace.decorators.js';

interface RoutedRequest {
  url?: string;
  originalUrl?: string;
  method?: string;
  route?: { path?: string };
  baseUrl?: string;
  routeOptions?: { url?: string };
}

export function routeTemplate(request: RoutedRequest): string | undefined {
  if (request.route?.path !== undefined) return `${request.baseUrl ?? ''}${request.route.path}`;
  return request.routeOptions?.url;
}

@Injectable()
export class TracingInterceptor implements NestInterceptor {
  private readonly excluded: RegExp[];

  constructor(
    private readonly requestContext: RequestContext,
    @Inject(OBSERVABILITY_OPTIONS) options: ResolvedObservabilityOptions,
  ) {
    this.excluded = compileExcludedUrls(options.config.EXCLUDED_URLS);
  }

  intercept(executionContext: ExecutionContext, next: CallHandler): Observable<unknown> {
    const type = executionContext.getType();
    const request = type === 'http' ? (executionContext.switchToHttp().getRequest<RoutedRequest>()) : undefined;
    if (request !== undefined && isExcludedUrl(request.originalUrl ?? request.url, this.excluded)) {
      return next.handle();
    }
    const controller = executionContext.getClass().name;
    const handler = executionContext.getHandler().name;
    const functionName = `${controller}.${handler}`;
    const server = getRPCMetadata(context.active());
    const route = request === undefined ? undefined : routeTemplate(request);
    if (server?.type === RPCType.HTTP && route !== undefined) server.route = route;
    this.enrichParent(server?.span ?? trace.getActiveSpan(), route);
    return new Observable((subscriber) => {
      const span = trace
        .getTracer(TRACER_NAME)
        .startSpan(functionName, {
          kind: SpanKind.INTERNAL,
          attributes: {
            'code.function.name': functionName,
            'nest.controller': controller,
            'nest.handler': handler,
            'nest.context_type': type,
          },
        });
      let ended = false;
      const end = (): void => {
        if (ended) return;
        ended = true;
        span.end();
      };
      const subscription = context.with(trace.setSpan(context.active(), span), () =>
        next.handle().subscribe({
          next: (value) => subscriber.next(value),
          error: (error: unknown) => {
            recordSpanError(span, error);
            end();
            subscriber.error(error);
          },
          complete: () => {
            end();
            subscriber.complete();
          },
        }),
      );
      return () => {
        subscription.unsubscribe();
        end();
      };
    });
  }

  private enrichParent(parent: Span | undefined, route: string | undefined): void {
    if (parent === undefined) return;
    const requestId = this.requestContext.requestId;
    if (requestId !== undefined) parent.setAttribute('request.id', requestId);
    const actor = this.requestContext.actor;
    if (actor !== undefined) {
      parent.setAttribute('enduser.id', actor.id);
      if (actor.type !== undefined) parent.setAttribute('enduser.type', actor.type);
    }
    if (route !== undefined) parent.setAttribute('http.route', route);
  }
}
