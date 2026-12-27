import { BadRequestException, HttpException } from '@nestjs/common';
import { SpanStatusCode, trace } from '@opentelemetry/api';
import { InternalError, NotFoundError } from '@archinest/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InMemoryTelemetry } from '../testing/index.js';
import { errorType, isCancellation, isHandledClientError, metricOutcome, recordSpanError } from './span-errors.js';

class PaymentFailed extends Error {}

class CustomFailure extends Error {
  constructor() {
    super('custom');
    this.name = 'Custom';
  }
}

function abortError(): Error {
  return Object.assign(new Error('stop'), { name: 'AbortError' });
}

describe('errorType', () => {
  it('uses the code of a core error', () => {
    expect(errorType(new NotFoundError())).toBe('NOT_FOUND');
  });

  it('uses the class name of an error that keeps the generic name', () => {
    expect(new PaymentFailed().name).toBe('Error');
    expect(errorType(new PaymentFailed())).toBe('PaymentFailed');
    expect(errorType(new Error('x'))).toBe('Error');
  });

  it('uses the own name of an error', () => {
    expect(errorType(new TypeError('x'))).toBe('TypeError');
    expect(errorType(new CustomFailure())).toBe('Custom');
  });

  it('uses the type of a value that is not an error', () => {
    expect(errorType('boom')).toBe('string');
    expect(errorType(7)).toBe('number');
    expect(errorType({ message: 'x' })).toBe('object');
  });
});

describe('isHandledClientError', () => {
  it('accepts core and Nest errors below 500', () => {
    expect(isHandledClientError(new NotFoundError())).toBe(true);
    expect(isHandledClientError(new BadRequestException())).toBe(true);
    expect(isHandledClientError(new HttpException('x', 499))).toBe(true);
  });

  it('rejects server errors and plain errors', () => {
    expect(isHandledClientError(new InternalError())).toBe(false);
    expect(isHandledClientError(new HttpException('x', 500))).toBe(false);
    expect(isHandledClientError(new HttpException('x', 503))).toBe(false);
    expect(isHandledClientError(new Error('x'))).toBe(false);
  });
});

describe('isCancellation', () => {
  it('accepts only an error named AbortError', () => {
    expect(isCancellation(abortError())).toBe(true);
    expect(isCancellation(new Error('AbortError'))).toBe(false);
    expect(isCancellation({ name: 'AbortError' })).toBe(false);
  });
});

describe('metricOutcome', () => {
  it('labels failures, handled client errors and cancellations', () => {
    expect(metricOutcome(new TypeError('x'))).toEqual({ status: 'error', 'error.type': 'TypeError' });
    expect(metricOutcome(new InternalError())).toEqual({ status: 'error', 'error.type': 'INTERNAL_ERROR' });
    expect(metricOutcome(new NotFoundError())).toEqual({ status: 'ok' });
    expect(metricOutcome(abortError())).toEqual({ status: 'cancelled', 'error.type': 'AbortError' });
  });
});

describe('recordSpanError', () => {
  let telemetry: InMemoryTelemetry;

  beforeEach(() => {
    telemetry = new InMemoryTelemetry();
    telemetry.start();
  });

  afterEach(async () => {
    await telemetry.stop();
  });

  function record(error: unknown) {
    const span = trace.getTracer('spec').startSpan('work');
    recordSpanError(span, error);
    span.end();
    const finished = telemetry.spans[0]!;
    expect(finished.events.map((event) => event.name)).toEqual(['exception']);
    return finished;
  }

  it('marks a plain error as failed with its message', () => {
    const span = record(new TypeError('db down'));

    expect(span.status).toEqual({ code: SpanStatusCode.ERROR, message: 'db down' });
    expect(span.attributes['error.type']).toBe('TypeError');
  });

  it('cuts a long message to 256 characters', () => {
    const span = record(new Error('a'.repeat(300)));

    expect(span.status.message).toBe('a'.repeat(256));
  });

  it('leaves the status unset for a handled client error', () => {
    const span = record(new NotFoundError());

    expect(span.status.code).toBe(SpanStatusCode.UNSET);
    expect(span.attributes['error.type']).toBe('NOT_FOUND');
  });

  it('describes an abort as cancelled', () => {
    const span = record(abortError());

    expect(span.status).toEqual({ code: SpanStatusCode.ERROR, message: 'cancelled' });
    expect(span.attributes['error.type']).toBe('AbortError');
  });

  it('records a thrown string', () => {
    const span = record('boom');

    expect(span.status).toEqual({ code: SpanStatusCode.ERROR, message: 'boom' });
    expect(span.attributes['error.type']).toBe('string');
    expect(span.events[0]?.attributes?.['exception.message']).toBe('boom');
  });
});
