import type { CallHandler, ExecutionContext, MessageEvent, NestInterceptor } from '@nestjs/common';
import { SSE_METADATA } from '@nestjs/common/constants.js';
import { catchError, of, throwError } from 'rxjs';
import type { Observable } from 'rxjs';
import { captureException } from '../helpers/errors/capture.js';
import { resolveLanguage } from './error-body.js';
import type { ExceptionFilterOptions } from './error-body.js';
import { exceptionReply } from './exception-reply.js';

interface StreamResponse {
  headersSent?: boolean;
  raw?: { headersSent?: boolean };
}

function hasStarted(response: StreamResponse): boolean {
  return response.headersSent ?? response.raw?.headersSent ?? false;
}

export class SseErrorInterceptor implements NestInterceptor {
  constructor(private readonly options: ExceptionFilterOptions = {}) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const stream = next.handle();
    if (context.getType() !== 'http' || Reflect.getMetadata(SSE_METADATA, context.getHandler()) === undefined) return stream;
    const http = context.switchToHttp();
    return stream.pipe(
      catchError((error: unknown): Observable<MessageEvent> => {
        if (!hasStarted(http.getResponse<StreamResponse>())) return throwError(() => error);
        if (this.options.capture !== false) captureException(error);
        const request: unknown = this.options.language === undefined ? undefined : http.getRequest();
        const { body } = exceptionReply(error, resolveLanguage(this.options, request));
        return of({ type: 'error', data: body });
      }),
    );
  }
}
