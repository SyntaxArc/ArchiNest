import { SpanStatusCode } from '@opentelemetry/api';
import type { Attributes, Span } from '@opentelemetry/api';
import { BaseError } from '@archinest/core';

export const CLIENT_ERROR_THRESHOLD = 500;

const STATUS_DESCRIPTION_LIMIT = 256;
const GENERIC_ERROR_NAME = 'Error';

export function errorHttpStatus(error: unknown): number | undefined {
  if (error instanceof BaseError) return error.httpStatus;
  const candidate = error as { getStatus?: unknown } | null;
  if (candidate !== null && typeof candidate === 'object' && typeof candidate.getStatus === 'function') {
    const status = (candidate.getStatus as () => unknown).call(error);
    return typeof status === 'number' ? status : undefined;
  }
  return undefined;
}

export function errorType(error: unknown): string {
  if (error instanceof BaseError) return error.code;
  if (!(error instanceof Error)) return typeof error;
  return error.name === GENERIC_ERROR_NAME ? error.constructor.name : error.name;
}

export function isCancellation(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export function isHandledClientError(error: unknown): boolean {
  const status = errorHttpStatus(error);
  return status !== undefined && status < CLIENT_ERROR_THRESHOLD;
}

export function metricOutcome(error: unknown): Attributes {
  if (isCancellation(error)) return { status: 'cancelled', 'error.type': errorType(error) };
  if (isHandledClientError(error)) return { status: 'ok' };
  return { status: 'error', 'error.type': errorType(error) };
}

export function recordSpanError(span: Span, error: unknown): void {
  span.recordException(error instanceof Error ? error : String(error));
  span.setAttribute('error.type', errorType(error));
  if (isHandledClientError(error)) return;
  const description = isCancellation(error) ? 'cancelled' : error instanceof Error ? error.message : String(error);
  span.setStatus({ code: SpanStatusCode.ERROR, message: description.slice(0, STATUS_DESCRIPTION_LIMIT) });
}
