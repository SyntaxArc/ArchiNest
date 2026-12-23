import { context, SpanStatusCode, trace } from '@opentelemetry/api';
import type { Span } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { InternalError } from '../../models/errors/system.errors.js';
import { NotFoundError } from '../../models/errors/resource.errors.js';
import { captureException } from './capture.js';

function capturedOnSpan(error: unknown): { exceptions: unknown[]; statuses: unknown[] } {
  const exceptions: unknown[] = [];
  const statuses: unknown[] = [];
  const span = {
    isRecording: () => true,
    recordException: (value: unknown) => exceptions.push(value),
    setStatus: (value: unknown) => statuses.push(value),
  } as unknown as Span;
  context.with(trace.setSpan(context.active(), span), () => captureException(error));
  return { exceptions, statuses };
}

describe('captureException', () => {
  beforeAll(() => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  afterAll(() => {
    context.disable();
    vi.restoreAllMocks();
  });

  it('records the exception on the active span and marks server errors', () => {
    const error = new InternalError();

    expect(capturedOnSpan(error)).toEqual({
      exceptions: [error],
      statuses: [{ code: SpanStatusCode.ERROR, message: error.message }],
    });
  });

  it('leaves the span status alone for client errors', () => {
    expect(capturedOnSpan(new NotFoundError()).statuses).toEqual([]);
  });
});
