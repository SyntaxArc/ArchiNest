import type { Metadata } from '@grpc/grpc-js';
import type { ExecutionContext } from '@nestjs/common';

export interface GrpcServerCallLike {
  metadata: Metadata;
  getPath(): string;
  getPeer(): string;
}

export interface GrpcCall {
  path: string;
  peer: string;
  metadata: Metadata;
  data: unknown;
  call: GrpcServerCallLike;
}

export function grpcCallOf(context: ExecutionContext): GrpcCall {
  const call = context.getArgByIndex<GrpcServerCallLike>(2);
  return {
    path: call.getPath(),
    peer: call.getPeer(),
    metadata: context.switchToRpc().getContext<Metadata>(),
    data: context.switchToRpc().getData<unknown>(),
    call,
  };
}
