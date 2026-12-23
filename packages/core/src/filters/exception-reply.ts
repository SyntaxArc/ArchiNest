import { HttpException, HttpStatus } from '@nestjs/common';
import { BaseError } from '../models/errors/base.error.js';
import { UnknownError } from '../models/errors/system.errors.js';
import type { LanguageType } from '../models/types/language.type.js';
import { toErrorBody } from './error-body.js';

export interface Reply {
  status: number;
  body: object | string;
}

interface ExposedError {
  status: number;
  message: string;
  expose: true;
}

function isExposedError(value: unknown): value is ExposedError {
  if (!(value instanceof Error)) return false;
  const { status, expose } = value as Error & { status?: unknown; expose?: unknown };
  return expose === true && typeof status === 'number' && status >= 400 && status < 500;
}

function parserFailure(exception: HttpException): string | undefined {
  const cause = exception.cause as { type?: unknown } | undefined;
  return typeof cause?.type === 'string' ? cause.type : undefined;
}

export function exceptionReply(exception: unknown, language: LanguageType, capture?: (error: unknown) => void): Reply {
  if (exception instanceof HttpException) {
    const failure = parserFailure(exception);
    if (failure === 'entity.too.large') return { status: HttpStatus.PAYLOAD_TOO_LARGE, body: 'Content Too Large' };
    if (failure === 'parameters.too.many') {
      return { status: HttpStatus.BAD_REQUEST, body: { statusCode: 400, message: exception.message } };
    }
    const status = exception.getStatus();
    if (status >= Number(HttpStatus.INTERNAL_SERVER_ERROR)) capture?.(exception);
    const answer = exception.getResponse();
    return { status, body: typeof answer === 'string' ? { statusCode: status, message: answer } : answer };
  }
  if (isExposedError(exception)) {
    return { status: exception.status, body: { statusCode: exception.status, message: exception.message } };
  }
  capture?.(exception);
  const error = exception instanceof BaseError ? exception : new UnknownError(undefined, { cause: exception });
  const body = toErrorBody(error, language);
  return { status: body.statusCode, body };
}
