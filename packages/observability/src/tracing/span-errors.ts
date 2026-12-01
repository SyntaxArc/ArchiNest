import { SpanStatusCode } from '@opentelemetry/api';
import type { Span } from '@opentelemetry/api';
import { BaseError } from '@archinest/core';

export const CLIENT_ERROR_THRESHOLD = 500;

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
  if (error instanceof Error) return error.name;
  return typeof error;
}

export function isHandledClientError(error: unknown): boolean {
  const status = errorHttpStatus(error);
  return status !== undefined && status < CLIENT_ERROR_THRESHOLD;
}

export function recordSpanError(span: Span, error: unknown): void {
  span.recordException(error instanceof Error ? error : String(error));
  span.setAttribute('error.type', errorType(error));
  if (!isHandledClientError(error)) {
    span.setStatus({ code: SpanStatusCode.ERROR, message: error instanceof Error ? error.message : String(error) });
  }
}
