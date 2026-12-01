import { SetMetadata } from '@nestjs/common';
import type { CustomDecorator } from '@nestjs/common';
import type { RateLimitWindow } from './rate-limit-window.js';

export const RATE_LIMIT_METADATA = 'archinest:rate-limit';
export const SKIP_RATE_LIMIT_METADATA = 'archinest:skip-rate-limit';

export interface RateLimitRequestContext {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string };
  user?: { id?: unknown; sub?: unknown; userId?: unknown };
}

export interface RateLimitDecoratorOptions {
  scope?: string;
  cost?: number;
  identify?: (request: RateLimitRequestContext) => string | undefined;
}

export interface RateLimitMetadata extends RateLimitDecoratorOptions {
  windows: readonly RateLimitWindow[];
}

export function RateLimit(
  windows: RateLimitWindow | readonly RateLimitWindow[],
  options: RateLimitDecoratorOptions = {},
): CustomDecorator<string> {
  const metadata: RateLimitMetadata = {
    ...options,
    windows: Array.isArray(windows) ? (windows as readonly RateLimitWindow[]) : [windows as RateLimitWindow],
  };
  return SetMetadata(RATE_LIMIT_METADATA, metadata);
}

export function SkipRateLimit(): CustomDecorator<string> {
  return SetMetadata(SKIP_RATE_LIMIT_METADATA, true);
}
