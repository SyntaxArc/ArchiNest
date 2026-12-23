import { Catch, HttpException, HttpStatus, Inject, Optional } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { captureException } from '../helpers/errors/capture.js';
import { BaseError } from '../models/errors/base.error.js';
import { UnknownError } from '../models/errors/system.errors.js';
import { EXCEPTION_FILTER_OPTIONS, resolveLanguage, toErrorBody } from './error-body.js';
import type { ExceptionFilterOptions } from './error-body.js';

interface Reply {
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

@Catch()
export class ApplicationExceptionFilter implements ExceptionFilter<unknown> {
  constructor(
    private readonly httpAdapterHost: HttpAdapterHost,
    @Optional() @Inject(EXCEPTION_FILTER_OPTIONS) private readonly options: ExceptionFilterOptions = {},
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const { httpAdapter } = this.httpAdapterHost;
    const http = host.switchToHttp();
    const response: unknown = http.getResponse();
    const request: unknown = this.options.language === undefined ? undefined : http.getRequest();
    const reply = this.replyFor(exception, request);
    if (httpAdapter.isHeadersSent(response)) {
      httpAdapter.end(response);
      return;
    }
    if (typeof reply.body === 'string') httpAdapter.setHeader(response, 'content-type', 'text/plain; charset=utf-8');
    httpAdapter.reply(response, reply.body, reply.status);
  }

  private replyFor(exception: unknown, request: unknown): Reply {
    if (exception instanceof HttpException) {
      const failure = parserFailure(exception);
      if (failure === 'entity.too.large') return { status: HttpStatus.PAYLOAD_TOO_LARGE, body: 'Content Too Large' };
      if (failure === 'parameters.too.many') {
        return { status: HttpStatus.BAD_REQUEST, body: { statusCode: 400, message: exception.message } };
      }
      const status = exception.getStatus();
      if (status >= Number(HttpStatus.INTERNAL_SERVER_ERROR)) this.capture(exception);
      const answer = exception.getResponse();
      return { status, body: typeof answer === 'string' ? { statusCode: status, message: answer } : answer };
    }
    if (isExposedError(exception)) {
      return { status: exception.status, body: { statusCode: exception.status, message: exception.message } };
    }
    this.capture(exception);
    const error = exception instanceof BaseError ? exception : new UnknownError(undefined, { cause: exception });
    const body = toErrorBody(error, resolveLanguage(this.options, request));
    return { status: body.statusCode, body };
  }

  private capture(exception: unknown): void {
    if (this.options.capture !== false) captureException(exception);
  }
}
