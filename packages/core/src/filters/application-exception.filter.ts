import { Catch, Inject, Optional } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { captureException } from '../helpers/errors/capture.js';
import { EXCEPTION_FILTER_OPTIONS, resolveLanguage } from './error-body.js';
import type { ExceptionFilterOptions } from './error-body.js';
import { exceptionReply } from './exception-reply.js';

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
    const capture = this.options.capture !== false ? captureException : undefined;
    const reply = exceptionReply(exception, resolveLanguage(this.options, request), capture);
    if (httpAdapter.isHeadersSent(response)) {
      httpAdapter.end(response);
      return;
    }
    if (typeof reply.body === 'string') httpAdapter.setHeader(response, 'content-type', 'text/plain; charset=utf-8');
    httpAdapter.reply(response, reply.body, reply.status);
  }
}
