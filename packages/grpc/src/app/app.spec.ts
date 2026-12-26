import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import { APPLICATION_LOGGER, BaseConfig } from '@archinest/core';
import { ChannelCredentials, loadPackageDefinition, status } from '@grpc/grpc-js';
import type { ServiceError } from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { Controller, Logger, Module } from '@nestjs/common';
import type { INestMicroservice } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { freePort } from '../../../../test-support/free-port.js';
import { GrpcRateLimit } from '../rate-limit/decorator.js';
import { createGrpcApp } from './app.js';

const PROTO = fileURLToPath(new URL('../../../../features/proto/test_service.proto', import.meta.url));
const PACKAGE = 'archinest.test.v1';

const waiting: (() => void)[] = [];

@Controller()
class SlowController {
  @GrpcMethod('TestService', 'Unary')
  async unary(request: { data: string }): Promise<{ data: string }> {
    if (request.data === 'hold') await new Promise<void>((resolve) => waiting.push(resolve));
    return { data: request.data };
  }
}

@Controller()
class LimitedController {
  @GrpcRateLimit({ callsCount: 1, minutes: 1 })
  @GrpcMethod('TestService', 'Unary')
  async unary(): Promise<{ data: string }> {
    return { data: 'ok' };
  }
}

type Unary = (request: { data: string }, done: (error: ServiceError | null, reply?: { data: string }) => void) => void;
type ClientConstructor = new (url: string, credentials: ChannelCredentials) => { unary: Unary; close(): void };

describe('createGrpcApp', () => {
  let app: INestMicroservice | undefined;
  let client: InstanceType<ClientConstructor> | undefined;

  afterEach(async () => {
    client?.close();
    await app?.close();
  });

  const start = async (controller: typeof SlowController | typeof LimitedController, env: Record<string, string>): Promise<void> => {
    @Module({ controllers: [controller] })
    class TestModule {}
    const url = `127.0.0.1:${await freePort()}`;
    app = await createGrpcApp(TestModule, BaseConfig.load({ env }), { url, package: PACKAGE, protoPath: PROTO, logger: false });
    await app.listen();
    const definition = loadPackageDefinition(loadSync(PROTO)) as unknown as {
      archinest: { test: { v1: { TestService: ClientConstructor } } };
    };
    client = new definition.archinest.test.v1.TestService(url, ChannelCredentials.createInsecure());
  };

  const call = (data: string): Promise<string | undefined> =>
    new Promise((resolve, reject) => {
      client?.unary({ data }, (error, reply) => (error === null ? resolve(reply?.data) : reject(error)));
    });

  it('hands the messages of Nest to the logger that the application registers', async () => {
    const logger = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };

    @Module({ controllers: [SlowController], providers: [{ provide: APPLICATION_LOGGER, useValue: logger }] })
    class LoggedModule {}

    try {
      const url = `127.0.0.1:${await freePort()}`;
      app = await createGrpcApp(LoggedModule, BaseConfig.load({ env: {} }), { url, package: PACKAGE, protoPath: PROTO });

      expect(logger.log).toHaveBeenCalledWith('Starting Nest application...', 'NestFactory');
    } finally {
      Logger.overrideLogger(false);
    }
  });

  it('starts an application that registers no logger', async () => {
    Logger.overrideLogger(false);
    const exit = vi.spyOn(process, 'exit');

    @Module({ controllers: [SlowController] })
    class PlainModule {}

    try {
      const url = `127.0.0.1:${await freePort()}`;
      app = await createGrpcApp(PlainModule, BaseConfig.load({ env: {} }), { url, package: PACKAGE, protoPath: PROTO });

      expect(exit).not.toHaveBeenCalled();
    } finally {
      exit.mockRestore();
    }
  });

  it('refuses calls above MAX_CONCURRENT_RPCS', async () => {
    await start(SlowController, { GRPC__MAX_CONCURRENT_RPCS: '1' });
    const held = call('hold');
    await expect.poll(() => waiting.length).toBe(1);
    await expect(call('refused')).rejects.toMatchObject({ code: status.RESOURCE_EXHAUSTED });
    waiting.shift()?.();
    await expect(held).resolves.toBe('hold');
    await expect(call('next')).resolves.toBe('next');
  });

  it('counts rate limits in the configured Redis when no store is given', async () => {
    await start(LimitedController, {
      GRPC_RATE_LIMIT__IS_ENABLED: 'true',
      REDIS__MASTER_HOST: '127.0.0.1',
      REDIS__PORT: String(await freePort()),
      REDIS__SOCKET_CONNECT_TIMEOUT: '1',
      REDIS__RETRY__ATTEMPTS: '0',
    });
    await expect(call('a')).rejects.toMatchObject({ code: status.UNAVAILABLE });
  });
});
