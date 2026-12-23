import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import { BaseConfig } from '@archinest/core';
import { createGrpcApp, grpcChannelCredentials, grpcChannelOptions, iterateStreamResult } from '@archinest/grpc';
import type { CreateGrpcAppOptions } from '@archinest/grpc';
import { loadPackageDefinition, Metadata } from '@grpc/grpc-js';
import type { Client, ClientOptions, Interceptor, ServiceError } from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { Controller, Module } from '@nestjs/common';
import type { INestMicroservice, ModuleMetadata, Type } from '@nestjs/common';
import { GrpcMethod, GrpcStreamMethod, Payload } from '@nestjs/microservices';
import { firstValueFrom, map, toArray } from 'rxjs';
import type { Observable } from 'rxjs';
import { freePort } from './test_helpers_otel.js';
import type { ScenarioContext } from './scenario_context.js';

export const TEST_PROTO = fileURLToPath(new URL('./proto/test_service.proto', import.meta.url));
export const TEST_PACKAGE = 'archinest.test.v1';
export const UNARY_PATH = `/${TEST_PACKAGE}.TestService/Unary`;

export interface TestMessage {
  data: string;
  userId?: string;
}

export interface TestBehaviour {
  unary?: (request: TestMessage, second: never) => unknown;
  serverStream?: (request: TestMessage, second: never) => unknown;
}

export type RpcKind = 'unary_unary' | 'unary_stream' | 'stream_unary' | 'stream_stream';

export class GrpcTestConfig extends BaseConfig {}

export interface TestServerOptions extends Partial<CreateGrpcAppOptions> {
  config?: BaseConfig;
  behaviour?: TestBehaviour;
  decorators?: MethodDecorator[];
  secondParameter?: () => ParameterDecorator;
  imports?: ModuleMetadata['imports'];
}

export interface TestServer {
  app: INestMicroservice;
  url: string;
  config: BaseConfig;
}

export interface RpcOutcome {
  messages: string[];
  error?: ServiceError;
}

export interface CallOptions {
  data?: string;
  userId?: string;
  metadata?: Record<string, string | string[]>;
  interceptors?: Interceptor[];
  config?: BaseConfig;
}

function testController(
  behaviour: TestBehaviour,
  decorators: MethodDecorator[],
  secondParameter: TestServerOptions['secondParameter'],
): Type<unknown> {
  class TestController {
    unary(request: TestMessage, second: never): unknown {
      return behaviour.unary === undefined ? { data: request.data } : behaviour.unary(request, second);
    }

    serverStream(request: TestMessage, second: never): unknown {
      if (behaviour.serverStream !== undefined) return behaviour.serverStream(request, second);
      return iterateStreamResult(request.data.split(',').map((data) => ({ data })));
    }

    clientStream(requests: Observable<TestMessage>): Promise<TestMessage> {
      return firstValueFrom(
        requests.pipe(
          map((request) => request.data),
          toArray(),
          map((parts) => ({ data: parts.join(',') })),
        ),
      );
    }

    bidi(requests: Observable<TestMessage>): Observable<TestMessage> {
      return requests.pipe(map((request) => ({ data: request.data })));
    }
  }
  const handlers: [keyof TestController, MethodDecorator][] = [
    ['unary', GrpcMethod('TestService', 'Unary')],
    ['serverStream', GrpcMethod('TestService', 'ServerStream')],
    ['clientStream', GrpcStreamMethod('TestService', 'ClientStream')],
    ['bidi', GrpcStreamMethod('TestService', 'Bidi')],
  ];
  for (const [name, route] of handlers) {
    const descriptor = Object.getOwnPropertyDescriptor(TestController.prototype, name) as PropertyDescriptor;
    for (const decorate of [route, ...decorators]) decorate(TestController.prototype, name, descriptor);
    Object.defineProperty(TestController.prototype, name, descriptor);
    if (secondParameter !== undefined && (name === 'unary' || name === 'serverStream')) {
      Payload()(TestController.prototype, name, 0);
      secondParameter()(TestController.prototype, name, 1);
    }
  }
  Controller()(TestController);
  return TestController;
}

export async function startGrpcServer(world: ScenarioContext, options: TestServerOptions = {}): Promise<TestServer> {
  const { config = new GrpcTestConfig(), behaviour = {}, decorators = [], imports = [], secondParameter, ...appOptions } =
    options;
  class TestGrpcModule {}
  Module({ imports, controllers: [testController(behaviour, decorators, secondParameter)] })(TestGrpcModule);
  const url = appOptions.url ?? `127.0.0.1:${await freePort()}`;
  const app = await createGrpcApp(TestGrpcModule, config, {
    logger: false,
    ...appOptions,
    url,
    package: TEST_PACKAGE,
    protoPath: TEST_PROTO,
  });
  world.onCleanup(() => app.close());
  await app.listen();
  const server = { app, url, config };
  world.store('grpc.server', server);
  return server;
}

export function grpcServer(world: ScenarioContext): TestServer {
  return world.require<TestServer>('grpc.server');
}

type ClientConstructor = new (url: string, credentials: unknown, options: ClientOptions) => Client;

interface DynamicClient {
  unary(request: TestMessage, metadata: Metadata, callback: (error: ServiceError | null, reply: TestMessage) => void): void;
  serverStream(request: TestMessage, metadata: Metadata): NodeJS.ReadableStream;
  clientStream(
    metadata: Metadata,
    callback: (error: ServiceError | null, reply: TestMessage) => void,
  ): NodeJS.WritableStream;
  bidi(metadata: Metadata): NodeJS.ReadWriteStream;
}

function testClient(url: string, config: BaseConfig, interceptors: Interceptor[]): DynamicClient & Client {
  const definition = loadPackageDefinition(loadSync(TEST_PROTO)) as unknown as {
    archinest: { test: { v1: { TestService: ClientConstructor } } };
  };
  const ServiceClient = definition.archinest.test.v1.TestService;
  return new ServiceClient(url, grpcChannelCredentials(config.GRPC.STUB_TLS), {
    ...grpcChannelOptions(config.GRPC),
    'grpc.service_config': JSON.stringify({ methodConfig: [{ name: [{}], timeout: '5s' }] }),
    interceptors,
  }) as unknown as DynamicClient & Client;
}

function collect(stream: NodeJS.ReadableStream): Promise<RpcOutcome> {
  return new Promise((resolve) => {
    const messages: string[] = [];
    stream.on('data', (reply: TestMessage) => messages.push(reply.data));
    stream.on('error', (error: ServiceError) => resolve({ messages, error }));
    stream.on('end', () => resolve({ messages }));
  });
}

function answered(resolve: (outcome: RpcOutcome) => void): (error: ServiceError | null, reply: TestMessage) => void {
  return (error, reply) => resolve(error === null ? { messages: [reply.data] } : { messages: [], error });
}

export async function invoke(url: string, kind: RpcKind, options: CallOptions = {}): Promise<RpcOutcome> {
  const client = testClient(url, options.config ?? new GrpcTestConfig(), options.interceptors ?? []);
  const metadata = new Metadata();
  for (const [key, value] of Object.entries(options.metadata ?? {})) {
    for (const item of [value].flat()) metadata.add(key, item);
  }
  const data = options.data ?? 'test';
  const request = { data, ...(options.userId === undefined ? {} : { userId: options.userId }) };
  try {
    if (kind === 'unary_unary') {
      return await new Promise((resolve) => client.unary(request, metadata, answered(resolve)));
    }
    if (kind === 'unary_stream') return await collect(client.serverStream(request, metadata));
    if (kind === 'stream_unary') {
      return await new Promise((resolve) => {
        const call = client.clientStream(metadata, answered(resolve));
        for (const part of data.split(',')) call.write({ data: part } as never);
        call.end();
      });
    }
    const call = client.bidi(metadata);
    const outcome = collect(call);
    for (const part of data.split(',')) call.write({ data: part } as never);
    call.end();
    return await outcome;
  } finally {
    client.close();
  }
}
