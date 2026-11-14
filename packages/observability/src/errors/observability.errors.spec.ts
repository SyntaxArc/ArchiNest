import { InternalError } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { ObservabilityError, ObservabilityStartError, toObservabilityError } from './observability.errors.js';

describe('observability errors', () => {
  it('belong to the core taxonomy as internal errors', () => {
    const error = new ObservabilityStartError({ service: 'x' });

    expect(error).toBeInstanceOf(InternalError);
    expect(error).toBeInstanceOf(ObservabilityError);
    expect(error.httpStatus).toBe(500);
    expect(error.code).toBe('OBSERVABILITY_START_FAILED');
    expect(error.details).toEqual({ service: 'x' });
  });

  it('wraps foreign errors keeping the cause and message', () => {
    const cause = new Error('exporter exploded');

    const wrapped = toObservabilityError(cause, { signal: 'traces' });

    expect(wrapped.cause).toBe(cause);
    expect(wrapped.message).toBe('exporter exploded');
    expect(wrapped.code).toBe('OBSERVABILITY_ERROR');
  });

  it('wraps non-error throwables and returns existing observability errors unchanged', () => {
    const existing = new ObservabilityError();

    expect(toObservabilityError('boom').message).toBe('boom');
    expect(toObservabilityError(existing)).toBe(existing);
  });
});
