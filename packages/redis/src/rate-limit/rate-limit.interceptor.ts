import { Inject, Injectable, Optional } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Observable } from 'rxjs';
import { RateLimitExceededError } from '@archinest/core';
import { RATE_LIMIT_METADATA, SKIP_RATE_LIMIT_METADATA } from './rate-limit.decorator.js';
import type { RateLimitMetadata, RateLimitRequestContext } from './rate-limit.decorator.js';
import { RateLimiter } from './rate-limiter.js';
import type { RateLimitResult } from './rate-limiter.js';
import type { RateLimitWindow } from './rate-limit-window.js';

export interface RateLimitInterceptorOptions {
  trustedProxies?: readonly string[];
  defaultWindows?: readonly RateLimitWindow[];
  skipPaths?: readonly string[];
  headers?: boolean;
}

export const RATE_LIMIT_INTERCEPTOR_OPTIONS = Symbol('ARCHINEST_REDIS_RATE_LIMIT_INTERCEPTOR_OPTIONS');

interface ResponseLike {
  setHeader?: (name: string, value: string) => unknown;
  header?: (name: string, value: string) => unknown;
}

type HttpRequest = RateLimitRequestContext & { url?: string; originalUrl?: string };

function firstValue(header: string | string[] | undefined): string | undefined {
  const value = Array.isArray(header) ? header[0] : header;
  return value?.split(',')[0]?.trim() || undefined;
}

@Injectable()
export class RateLimitInterceptor implements NestInterceptor {
  private readonly trustedProxies: ReadonlySet<string>;
  private readonly defaultWindows: readonly RateLimitWindow[];
  private readonly skipPaths: readonly string[];
  private readonly emitHeaders: boolean;

  constructor(
    private readonly limiter: RateLimiter,
    private readonly reflector: Reflector,
    @Optional() @Inject(RATE_LIMIT_INTERCEPTOR_OPTIONS) options: RateLimitInterceptorOptions = {},
  ) {
    this.trustedProxies = new Set(options.trustedProxies ?? []);
    this.defaultWindows = options.defaultWindows ?? [];
    this.skipPaths = options.skipPaths ?? [];
    this.emitHeaders = options.headers ?? true;
  }

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    if (context.getType() !== 'http') return next.handle();
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean | undefined>(SKIP_RATE_LIMIT_METADATA, targets) === true) {
      return next.handle();
    }
    const declared = this.reflector.getAllAndOverride<RateLimitMetadata | undefined>(RATE_LIMIT_METADATA, targets);
    const windows = declared?.windows ?? this.defaultWindows;
    if (windows.length === 0) return next.handle();

    const http = context.switchToHttp();
    const request = http.getRequest<HttpRequest>();
    const path = request.originalUrl ?? request.url ?? '';
    if (this.skipPaths.some((skipped) => path.startsWith(skipped))) return next.handle();

    const identity = declared?.identify?.(request) ?? this.identify(request);
    const scope = declared?.scope ?? `${context.getClass().name}.${context.getHandler().name}`;
    const result = await this.limiter.consume(identity, windows, { scope, cost: declared?.cost });
    const response = http.getResponse<ResponseLike>();
    this.writeHeaders(response, result);
    if (!result.allowed) {
      throw new RateLimitExceededError({
        retryAfterSeconds: result.retryAfterSeconds,
        limit: result.limit,
        windowMs: result.window.windowMs,
      });
    }
    return next.handle();
  }

  private identify(request: RateLimitRequestContext): string {
    const subject = request.user?.id ?? request.user?.sub ?? request.user?.userId;
    if (typeof subject === 'string' && subject !== '') return `user:${subject}`;
    if (typeof subject === 'number' || typeof subject === 'bigint') return `user:${subject}`;
    return `ip:${this.clientAddress(request)}`;
  }

  private clientAddress(request: RateLimitRequestContext): string {
    const peer = request.socket?.remoteAddress ?? request.ip ?? 'unknown';
    if (this.trustedProxies.has(peer)) {
      const forwarded = firstValue(request.headers['x-forwarded-for']);
      if (forwarded !== undefined) return forwarded;
    }
    return peer;
  }

  private writeHeaders(response: ResponseLike, result: RateLimitResult): void {
    if (!this.emitHeaders) return;
    const write = (name: string, value: number): void => {
      if (typeof response.setHeader === 'function') response.setHeader(name, String(value));
      else if (typeof response.header === 'function') response.header(name, String(value));
    };
    write('X-RateLimit-Limit', result.limit);
    write('X-RateLimit-Remaining', result.remaining);
    write('X-RateLimit-Reset', result.resetSeconds);
    if (!result.allowed) write('Retry-After', result.retryAfterSeconds);
  }
}
