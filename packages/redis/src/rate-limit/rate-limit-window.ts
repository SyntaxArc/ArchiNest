import { InvalidArgumentError } from '@archinest/core';

export interface RateLimitWindow {
  limit: number;
  windowMs: number;
}

export interface RateLimitWindowInput {
  calls?: number;
  milliseconds?: number;
  seconds?: number;
  minutes?: number;
  hours?: number;
  days?: number;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function rateLimitWindow(input: RateLimitWindowInput): RateLimitWindow {
  const limit = input.calls ?? 1;
  const parts = [input.milliseconds, input.seconds, input.minutes, input.hours, input.days];
  if (!Number.isInteger(limit) || limit < 1) {
    throw new InvalidArgumentError({ detail: 'calls must be a positive integer' });
  }
  if (parts.some((part) => part !== undefined && (!Number.isFinite(part) || part < 0))) {
    throw new InvalidArgumentError({ detail: 'rate limit window components must not be negative' });
  }
  const windowMs =
    (input.milliseconds ?? 0) +
    (input.seconds ?? 0) * SECOND +
    (input.minutes ?? 0) * MINUTE +
    (input.hours ?? 0) * HOUR +
    (input.days ?? 0) * DAY;
  if (windowMs <= 0) {
    throw new InvalidArgumentError({ detail: 'rate limit window must be greater than 0 milliseconds' });
  }
  return { limit, windowMs };
}

export const perSecond = (calls: number): RateLimitWindow => rateLimitWindow({ calls, seconds: 1 });
export const perMinute = (calls: number): RateLimitWindow => rateLimitWindow({ calls, minutes: 1 });
export const perHour = (calls: number): RateLimitWindow => rateLimitWindow({ calls, hours: 1 });
export const perDay = (calls: number): RateLimitWindow => rateLimitWindow({ calls, days: 1 });

export function windowSuffix(window: RateLimitWindow): string {
  return `${window.limit}x${window.windowMs}ms`;
}
