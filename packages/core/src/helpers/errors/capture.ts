import { Logger } from '@nestjs/common';
import { SpanStatusCode, trace } from '@opentelemetry/api';
import { BaseError } from '../../models/errors/base.error.js';

const logger = new Logger('ErrorUtils');

export function captureException(exception: unknown): void {
  const error = exception instanceof Error ? exception : new Error(String(exception));
  logger.error(`An exception occurred: ${error.name}: ${error.message}`, error.stack);
  const span = trace.getActiveSpan();
  if (span === undefined || !span.isRecording()) return;
  span.recordException(error);
  if (error instanceof BaseError && error.httpStatus < 500) return;
  span.setStatus({ code: SpanStatusCode.ERROR, message: error.message });
}
