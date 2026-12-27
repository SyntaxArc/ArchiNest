import { createRequire } from 'node:module';
import { Logger } from '@nestjs/common';
import { BaseError } from '../../models/errors/base.error.js';

type Telemetry = typeof import('@opentelemetry/api');

const STATUS_DESCRIPTION_LIMIT = 256;

const logger = new Logger('ErrorUtils');
const load = createRequire(import.meta.url);
let telemetry: Telemetry | null | undefined;

function openTelemetry(): Telemetry | null {
  if (telemetry === undefined) {
    try {
      telemetry = load('@opentelemetry/api') as Telemetry;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'MODULE_NOT_FOUND') throw error;
      telemetry = null;
    }
  }
  return telemetry;
}

export function captureException(exception: unknown): void {
  const error = exception instanceof Error ? exception : new Error(String(exception));
  logger.error(`An exception occurred: ${error.name}: ${error.message}`, error);
  const api = openTelemetry();
  const span = api?.trace.getActiveSpan();
  if (api === null || span === undefined || !span.isRecording()) return;
  span.recordException(error);
  if (error instanceof BaseError && error.httpStatus < 500) return;
  span.setStatus({ code: api.SpanStatusCode.ERROR, message: error.message.slice(0, STATUS_DESCRIPTION_LIMIT) });
}
