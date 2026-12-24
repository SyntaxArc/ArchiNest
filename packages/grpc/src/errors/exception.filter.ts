import { InvalidArgumentError, PermissionDeniedError, UnauthenticatedError } from '@archinest/core';
import type { BaseError, LanguageType } from '@archinest/core';
import { Metadata, status } from '@grpc/grpc-js';
import { Catch, HttpException, HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import type { RpcExceptionFilter } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { throwError } from 'rxjs';
import type { Observable } from 'rxjs';
import { configuredLanguage, mapGrpcError } from './status-error.js';

export interface GrpcExceptionFilterOptions {
  language?: LanguageType | ((metadata: Metadata) => LanguageType);
  capture?: boolean;
  validationErrorsAsInternal?: boolean;
}

export const GRPC_EXCEPTION_FILTER_OPTIONS = Symbol('GRPC_EXCEPTION_FILTER_OPTIONS');

const HTTP_ERRORS: Partial<Record<number, new () => BaseError>> = {
  [HttpStatus.BAD_REQUEST]: InvalidArgumentError,
  [HttpStatus.UNAUTHORIZED]: UnauthenticatedError,
  [HttpStatus.FORBIDDEN]: PermissionDeniedError,
};

function isStatusObject(value: unknown): value is { code: status } {
  return typeof value === 'object' && value !== null && 'code' in value && typeof value.code === 'number';
}

function translated(exception: unknown): unknown {
  if (exception instanceof HttpException) {
    const ErrorClass = HTTP_ERRORS[exception.getStatus()];
    return ErrorClass === undefined ? exception : new ErrorClass();
  }
  if (exception instanceof RpcException && exception.getError() === 'Forbidden resource') {
    return new PermissionDeniedError();
  }
  return exception;
}

@Injectable()
@Catch()
export class GrpcExceptionFilter implements RpcExceptionFilter {
  constructor(
    @Optional() @Inject(GRPC_EXCEPTION_FILTER_OPTIONS) private readonly options: GrpcExceptionFilterOptions = {},
  ) {}

  catch(exception: unknown, host?: { switchToRpc(): { getContext(): unknown } }): Observable<never> {
    if (exception instanceof RpcException) {
      const deliberate = exception.getError();
      if (isStatusObject(deliberate)) return throwError(() => deliberate);
    }
    const reply = mapGrpcError(translated(exception), {
      language: this.languageFor(host?.switchToRpc().getContext()),
      capture: this.options.capture ?? true,
      validationErrorsAsInternal: this.options.validationErrorsAsInternal ?? false,
    });
    return throwError(() => reply);
  }

  private languageFor(metadata: unknown): LanguageType {
    const { language = configuredLanguage() } = this.options;
    if (typeof language !== 'function') return language;
    return language(metadata instanceof Metadata ? metadata : new Metadata());
  }
}
