import { Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import type { Observable } from 'rxjs';
import { grpcCallOf } from '../common/call.js';
import type { GrpcCall } from '../common/call.js';
import { parseMethodName } from '../common/method-name.js';
import type { GrpcMethodName } from '../common/method-name.js';

@Injectable()
export abstract class GrpcServerInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'rpc') return next.handle();
    const call = grpcCallOf(context);
    return this.interceptCall(call, next, parseMethodName(call.path));
  }

  protected abstract interceptCall(call: GrpcCall, next: CallHandler, method: GrpcMethodName): Observable<unknown>;
}
