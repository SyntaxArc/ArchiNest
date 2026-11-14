import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { InvalidArgumentError } from '@archinest/core';
import { CacheError } from '../errors/cache.errors.js';
import { toCacheError } from '../errors/redis-error.mapper.js';
import { RedisPort } from '../ports/redis.port.js';
import { windowSuffix } from './rate-limit-window.js';
import type { RateLimitWindow } from './rate-limit-window.js';

export interface RateLimiterOptions {
  keyPrefix?: string;
  failClosed?: boolean;
}

export interface ConsumeOptions {
  scope?: string;
  cost?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  resetSeconds: number;
  window: RateLimitWindow;
}

export const RATE_LIMITER_OPTIONS = Symbol('ARCHINEST_REDIS_RATE_LIMITER_OPTIONS');

const DEFAULT_PREFIX = 'ratelimit';

function secondsUntil(milliseconds: number, fallbackMs: number): number {
  return Math.max(1, Math.ceil((milliseconds > 0 ? milliseconds : fallbackMs) / 1000));
}

@Injectable()
export class RateLimiter {
  private readonly logger = new Logger(RateLimiter.name);
  private readonly prefix: string;
  private readonly failClosed: boolean;

  constructor(
    private readonly redis: RedisPort,
    @Optional() @Inject(RATE_LIMITER_OPTIONS) options: RateLimiterOptions = {},
  ) {
    this.prefix = options.keyPrefix ?? DEFAULT_PREFIX;
    this.failClosed = options.failClosed ?? false;
  }

  keyFor(identifier: string, window: RateLimitWindow, scope = 'default'): string {
    return `${this.prefix}:${scope}:${windowSuffix(window)}:${identifier}`;
  }

  async consume(
    identifier: string,
    windows: RateLimitWindow | readonly RateLimitWindow[],
    options: ConsumeOptions = {},
  ): Promise<RateLimitResult> {
    const list = Array.isArray(windows) ? (windows as readonly RateLimitWindow[]) : [windows as RateLimitWindow];
    const cost = options.cost ?? 1;
    if (list.length === 0) throw new InvalidArgumentError({ detail: 'at least one rate limit window is required' });
    if (!Number.isInteger(cost) || cost < 1) throw new InvalidArgumentError({ detail: 'cost must be a positive integer' });
    const results: RateLimitResult[] = [];
    for (const window of list) {
      const result = await this.consumeWindow(identifier, window, options.scope, cost);
      results.push(result);
      if (!result.allowed) return result;
    }
    return results.reduce((tightest, result) => (result.remaining < tightest.remaining ? result : tightest));
  }

  async peek(identifier: string, window: RateLimitWindow, scope?: string): Promise<number> {
    const raw = await this.redis.get(this.keyFor(identifier, window, scope));
    return raw === null ? 0 : Number(raw);
  }

  async reset(identifier: string, windows: RateLimitWindow | readonly RateLimitWindow[], scope?: string): Promise<void> {
    const list = Array.isArray(windows) ? (windows as readonly RateLimitWindow[]) : [windows as RateLimitWindow];
    await this.redis.delete(...list.map((window) => this.keyFor(identifier, window, scope)));
  }

  private async consumeWindow(
    identifier: string,
    window: RateLimitWindow,
    scope: string | undefined,
    cost: number,
  ): Promise<RateLimitResult> {
    const key = this.keyFor(identifier, window, scope);
    try {
      const [value, applied] = await this.redis.increx(key, {
        byInt: cost,
        uBound: window.limit,
        px: window.windowMs,
        enx: true,
      });
      const pttl = await this.redis.pttl(key);
      const resetSeconds = secondsUntil(pttl, window.windowMs);
      if (applied === 0) {
        return { allowed: false, limit: window.limit, remaining: Math.max(0, window.limit - value), retryAfterSeconds: resetSeconds, resetSeconds, window };
      }
      return { allowed: true, limit: window.limit, remaining: Math.max(0, window.limit - value), retryAfterSeconds: 0, resetSeconds, window };
    } catch (error) {
      const mapped = error instanceof CacheError ? error : toCacheError(error);
      if (this.failClosed) throw mapped;
      this.logger.warn(`Rate limit store unavailable, allowing the request: ${mapped.message}`);
      return {
        allowed: true,
        limit: window.limit,
        remaining: window.limit,
        retryAfterSeconds: 0,
        resetSeconds: Math.ceil(window.windowMs / 1000),
        window,
      };
    }
  }
}
