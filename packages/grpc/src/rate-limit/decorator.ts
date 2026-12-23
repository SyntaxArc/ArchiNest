import { RateLimitUtils } from '@archinest/core';
import type { RateLimitWindow, RateLimitWindowInput } from '@archinest/core';
import 'reflect-metadata';

export const GRPC_RATE_LIMIT_WINDOWS = Symbol('GRPC_RATE_LIMIT_WINDOWS');

export function GrpcRateLimit(input: RateLimitWindowInput = {}): MethodDecorator {
  const window = RateLimitUtils.computeRateLimitWindow(input);
  return (_target, _key, descriptor) => {
    const handler = descriptor.value as object;
    Reflect.defineMetadata(GRPC_RATE_LIMIT_WINDOWS, [...rateLimitWindowsOf(handler), window], handler);
  };
}

export function rateLimitWindowsOf(handler: object): readonly RateLimitWindow[] {
  return (Reflect.getMetadata(GRPC_RATE_LIMIT_WINDOWS, handler) as RateLimitWindow[] | undefined) ?? [];
}
