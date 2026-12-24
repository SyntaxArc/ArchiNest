import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import { BaseConfig, NotFoundError, UnavailableError } from '@archinest/core';
import { ChannelCredentials, loadPackageDefinition, status } from '@grpc/grpc-js';
import type { Interceptor, ServiceError, StatusObject } from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { Controller, Module } from '@nestjs/common';
import type { INestMicroservice } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { freePort } from '../../../../test-support/free-port.js';
import { createGrpcApp } from '../app/app.js';
import { GrpcClientInterceptor } from './client-interceptor.js';
import type { ClientCallDetails } from './client-interceptor.js';

const PROTO = fileURLToPath(new URL('../../../../features/proto/test_service.proto', import.meta.url));
const PACKAGE = 'archinest.test.v1';

@Controller()
class EchoController {
  @GrpcMethod('TestService', 'Unary')
  unary(request: { data: string }): { data: string } {
    if (request.data === 'missing') throw new NotFoundError();
    return { data: request.data };
  }
}

@Module({ controllers: [EchoController] })
class EchoModule {}

class Passing extends GrpcClientInterceptor {
  intercept(details: ClientCallDetails): ClientCallDetails {
    return details;
  }
}

type Done = (error: ServiceError | null, reply?: { data: string }) => void;
type Echo = { unary(request: { data: string }, done: Done): void; close(): void };
type EchoConstructor = new (url: string, credentials: ChannelCredentials, options: { interceptors: Interceptor[] }) => Echo;

describe('GrpcClientInterceptor', () => {
  let app: INestMicroservice;
  let url: string;
  let TestService: EchoConstructor;

  beforeAll(async () => {
    url = `127.0.0.1:${await freePort()}`;
    app = await createGrpcApp(EchoModule, BaseConfig.load({ env: {} }), { url, package: PACKAGE, protoPath: PROTO, logger: false });
    await app.listen();
    const definition = loadPackageDefinition(loadSync(PROTO)) as unknown as { archinest: { test: { v1: { TestService: EchoConstructor } } } };
    TestService = definition.archinest.test.v1.TestService;
  });
  afterAll(async () => {
    await app.close();
  });

  const call = async (interceptor: GrpcClientInterceptor, data: string, target = url): Promise<string | undefined> => {
    const client = new TestService(target, ChannelCredentials.createInsecure(), { interceptors: [interceptor.asInterceptor()] });
    try {
      return await new Promise((resolve, reject) => {
        client.unary({ data }, (error, reply) => (error === null ? resolve(reply?.data) : reject(error)));
      });
    } finally {
      client.close();
    }
  };

  it('replaces the request and the response asynchronously', async () => {
    class Rewriting extends Passing {
      override async interceptRequest(request: unknown): Promise<unknown> {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return { data: `${(request as { data: string }).data}-sent` };
      }

      override async interceptResponse(response: unknown): Promise<unknown> {
        return { data: `${(response as { data: string }).data}-received` };
      }
    }
    await expect(call(new Rewriting(), 'a')).resolves.toBe('a-sent-received');
  });

  it('sees the status of a failed call and may replace it', async () => {
    const seen: StatusObject[] = [];
    class Translating extends Passing {
      override interceptStatus(result: StatusObject): StatusObject {
        seen.push(result);
        return { ...result, code: status.ABORTED, details: 'translated' };
      }
    }
    await expect(call(new Translating(), 'missing')).rejects.toMatchObject({ code: status.ABORTED, details: 'translated' });
    expect(seen.map((result) => result.code)).toStrictEqual([status.NOT_FOUND]);
  });

  it('ends the call with the error a hook throws', async () => {
    class Refusing extends Passing {
      override async interceptRequest(): Promise<unknown> {
        throw new UnavailableError();
      }
    }
    class Failing extends Passing {
      override interceptResponse(): unknown {
        throw new Error('bad reply');
      }
    }
    class Closed extends GrpcClientInterceptor {
      async intercept(): Promise<ClientCallDetails> {
        throw new NotFoundError();
      }
    }
    await expect(call(new Refusing(), 'a')).rejects.toMatchObject({ code: status.UNAVAILABLE });
    await expect(call(new Failing(), 'a')).rejects.toMatchObject({ code: status.INTERNAL, details: 'bad reply' });
    await expect(call(new Closed(), 'a')).rejects.toMatchObject({ code: status.NOT_FOUND });
  });

  it('waits for the server when asked to', async () => {
    class Waiting extends GrpcClientInterceptor {
      intercept(details: ClientCallDetails): ClientCallDetails {
        return { ...details, waitForReady: true, timeoutSeconds: 0.2 };
      }
    }
    const closed = `127.0.0.1:${await freePort()}`;
    await expect(call(new Waiting(), 'a', closed)).rejects.toMatchObject({ code: status.DEADLINE_EXCEEDED });
    await expect(call(new Passing(), 'a', closed)).rejects.toMatchObject({ code: status.UNAVAILABLE });
  });
});
