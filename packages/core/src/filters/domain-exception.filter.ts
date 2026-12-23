import { Catch, Inject, Optional } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { captureException } from '../helpers/errors/capture.js';
import { BaseError } from '../models/errors/base.error.js';
import { EXCEPTION_FILTER_OPTIONS, resolveLanguage, toErrorBody } from './error-body.js';
import type { ExceptionFilterOptions } from './error-body.js';

@Catch(BaseError)
export class DomainExceptionFilter implements ExceptionFilter<BaseError> {
  constructor(
    private readonly httpAdapterHost: HttpAdapterHost,
    @Optional() @Inject(EXCEPTION_FILTER_OPTIONS) private readonly options: ExceptionFilterOptions = {},
  ) {}

  catch(error: BaseError, host: ArgumentsHost): void {
    const { httpAdapter } = this.httpAdapterHost;
    const http = host.switchToHttp();
    if (this.options.capture === true) captureException(error);
    const request: unknown = this.options.language === undefined ? undefined : http.getRequest();
    const body = toErrorBody(error, resolveLanguage(this.options, request));
    httpAdapter.reply(http.getResponse(), body, body.statusCode);
  }
}
