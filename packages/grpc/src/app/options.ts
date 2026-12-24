import { resolveConfig } from '@archinest/core';
import type { GrpcConfigSection } from '@archinest/core';
import type { Interceptor, ServerInterceptor } from '@grpc/grpc-js';
import type { Options as ProtoLoaderOptions } from '@grpc/proto-loader';
import { Transport } from '@nestjs/microservices';
import type { GrpcOptions } from '@nestjs/microservices';
import { concurrencyLimit } from './concurrency-limit.js';
import { grpcChannelCredentials, grpcServerCredentials } from './credentials.js';
import { keepRepeatedAuthorization } from './repeated-authorization.js';

export interface GrpcProtoOptions {
  package: string | string[];
  protoPath: string | string[];
  loader?: ProtoLoaderOptions;
}

export interface GrpcServerSetup extends GrpcProtoOptions {
  url?: string;
  serverInterceptors?: ServerInterceptor[];
}

export interface GrpcClientSetup extends GrpcProtoOptions {
  url: string;
  interceptors?: Interceptor[];
}

const COMPRESSION_ALGORITHMS = { none: 0, deflate: 1, gzip: 2 } as const;

export function grpcServerOptions(setup: GrpcServerSetup, config: GrpcConfigSection = resolveConfig().GRPC): GrpcOptions {
  const graceMs = config.SHUTDOWN_GRACE_SECONDS * 1000;
  const interceptors = [
    ...(config.MAX_CONCURRENT_RPCS === undefined ? [] : [concurrencyLimit(config.MAX_CONCURRENT_RPCS)]),
    ...(setup.serverInterceptors ?? []),
  ];
  return {
    transport: Transport.GRPC,
    options: {
      url: setup.url ?? `${config.SERVE_HOST}:${config.SERVE_PORT}`,
      package: setup.package,
      protoPath: setup.protoPath,
      ...(setup.loader === undefined ? {} : { loader: setup.loader }),
      credentials: grpcServerCredentials(config.TLS),
      onLoadPackageDefinition: (_definition, server) => keepRepeatedAuthorization(server),
      channelOptions: {
        ...config.SERVER_OPTIONS,
        ...(interceptors.length === 0 ? {} : { interceptors }),
      },
      ...(graceMs > 0 ? { gracefulShutdown: true, gracePeriod: graceMs } : {}),
    },
  };
}

export function grpcChannelOptions(config: GrpcConfigSection = resolveConfig().GRPC): Record<string, number | string> {
  const compression = config.STUB_COMPRESSION;
  return {
    ...config.STUB_OPTIONS,
    ...(compression === '' ? {} : { 'grpc.default_compression_algorithm': COMPRESSION_ALGORITHMS[compression] }),
  };
}

export function grpcClientOptions(setup: GrpcClientSetup, config: GrpcConfigSection = resolveConfig().GRPC): GrpcOptions {
  return {
    transport: Transport.GRPC,
    options: {
      url: setup.url,
      package: setup.package,
      protoPath: setup.protoPath,
      ...(setup.loader === undefined ? {} : { loader: setup.loader }),
      credentials: grpcChannelCredentials(config.STUB_TLS),
      channelOptions: {
        ...grpcChannelOptions(config),
        ...(setup.interceptors === undefined ? {} : { interceptors: setup.interceptors }),
      },
    },
  };
}
