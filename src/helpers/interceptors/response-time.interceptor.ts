import { Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { tap } from 'rxjs';
import type { Observable } from 'rxjs';

export const RESPONSE_TIME_HEADER = 'x-response-time-ms';

interface HeaderWriter {
  setHeader(name: string, value: string): void;
}

@Injectable()
export class ResponseTimeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const startedAt = performance.now();
    const response = context.switchToHttp().getResponse<HeaderWriter>();
    return next.handle().pipe(
      tap(() => {
        response.setHeader(RESPONSE_TIME_HEADER, (performance.now() - startedAt).toFixed(1));
      }),
    );
  }
}
