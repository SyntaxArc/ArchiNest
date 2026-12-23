import { InvalidArgumentError } from '../../models/errors/validation.errors.js';

export interface RateLimitWindowInput {
  callsCount?: number;
  milliseconds?: number;
  seconds?: number;
  minutes?: number;
  hours?: number;
  days?: number;
}

export interface RateLimitWindow {
  callsCount: number;
  windowMs: number;
}

export class RateLimitUtils {
  static computeRateLimitWindow(input: RateLimitWindowInput = {}): RateLimitWindow {
    const { callsCount = 1, milliseconds = 0, seconds = 0, minutes = 0, hours = 0, days = 0 } = input;
    if (callsCount < 1) throw new InvalidArgumentError({ detail: 'callsCount must be at least 1' });
    if (Math.min(milliseconds, seconds, minutes, hours, days) < 0) {
      throw new InvalidArgumentError({ detail: 'Rate limit window components must not be negative' });
    }
    const windowMs = milliseconds + 1000 * seconds + 60_000 * minutes + 3_600_000 * hours + 86_400_000 * days;
    if (windowMs <= 0) throw new InvalidArgumentError({ detail: 'Rate limit window must be greater than 0 milliseconds' });
    return { callsCount, windowMs };
  }
}
