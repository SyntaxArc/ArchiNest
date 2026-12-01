import { Catch, HttpStatus } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { BaseError } from '../models/errors/base.error.js';

export interface ErrorResponseBody {
  statusCode: number;
  code: string;
  message: string;
  details?: Readonly<Record<string, unknown>>;
}

export function toErrorBody(error: BaseError): ErrorResponseBody {
  const isInternal = error.httpStatus >= HttpStatus.INTERNAL_SERVER_ERROR;
  const body: ErrorResponseBody = {
    statusCode: error.httpStatus,
    code: error.code,
    message: isInternal ? 'Internal server error' : error.message,
  };
  if (!isInternal && error.details !== undefined) body.details = error.details;
  return body;
}

@Catch(BaseError)
export class DomainExceptionFilter implements ExceptionFilter<BaseError> {
  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  catch(error: BaseError, host: ArgumentsHost): void {
    const { httpAdapter } = this.httpAdapterHost;
    const body = toErrorBody(error);
    httpAdapter.reply(host.switchToHttp().getResponse(), body, body.statusCode);
  }
}
