import { InvalidArgumentError } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { perDay, perHour, perMinute, perSecond, rateLimitWindow, windowSuffix } from './rate-limit-window.js';

describe('rateLimitWindow', () => {
  it('combines time units into milliseconds', () => {
    expect(rateLimitWindow({ calls: 5, minutes: 1, seconds: 30, milliseconds: 500 })).toEqual({
      limit: 5,
      windowMs: 90_500,
    });
    expect(rateLimitWindow({ hours: 1, days: 1 })).toEqual({ limit: 1, windowMs: 90_000_000 });
  });

  it('has shorthands', () => {
    expect(perSecond(3)).toEqual({ limit: 3, windowMs: 1_000 });
    expect(perMinute(3)).toEqual({ limit: 3, windowMs: 60_000 });
    expect(perHour(3)).toEqual({ limit: 3, windowMs: 3_600_000 });
    expect(perDay(3)).toEqual({ limit: 3, windowMs: 86_400_000 });
  });

  it('rejects invalid input with InvalidArgumentError', () => {
    expect(() => rateLimitWindow({ calls: 0, seconds: 1 })).toThrow(InvalidArgumentError);
    expect(() => rateLimitWindow({ calls: 1.5, seconds: 1 })).toThrow(InvalidArgumentError);
    expect(() => rateLimitWindow({ seconds: -1 })).toThrow(InvalidArgumentError);
    expect(() => rateLimitWindow({})).toThrow(InvalidArgumentError);
  });

  it('names a window for keys', () => {
    expect(windowSuffix({ limit: 5, windowMs: 60_000 })).toBe('5x60000ms');
  });
});
