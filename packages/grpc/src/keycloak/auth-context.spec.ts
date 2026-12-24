import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import { BaseConfig } from '@archinest/core';
import { getAuthenticatedActor, KeycloakMock, KeycloakModule } from '@archinest/keycloak';
import { ChannelCredentials, loadPackageDefinition, Metadata } from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { Controller, Module } from '@nestjs/common';
import type { INestMicroservice } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { freePort } from '../../../../test-support/free-port.js';
import { createGrpcApp } from '../app/app.js';
import { GrpcKeycloakAuth } from './auth.decorator.js';

const PROTO = fileURLToPath(new URL('../../../../features/proto/test_service.proto', import.meta.url));
const PACKAGE = 'archinest.test.v1';
const SUBJECTS = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'];

@Controller()
class ContextController {
  @GrpcKeycloakAuth()
  @GrpcMethod('TestService', 'Unary')
  async unary(): Promise<{ data: string }> {
    await new Promise((resolve) => setTimeout(resolve, 5));
    return { data: getAuthenticatedActor().id };
  }
}

type Unary = (request: object, metadata: Metadata, done: (error: Error | null, reply: { data: string }) => void) => void;
type ClientConstructor = new (url: string, credentials: ChannelCredentials) => { unary: Unary; close(): void };

describe('gRPC authentication context', () => {
  const mock = new KeycloakMock();
  let app: INestMicroservice;
  let client: InstanceType<ClientConstructor>;

  beforeAll(async () => {
    @Module({ imports: [KeycloakModule.forTesting({ mock })], controllers: [ContextController] })
    class TestModule {}
    const url = `127.0.0.1:${await freePort()}`;
    app = await createGrpcApp(TestModule, BaseConfig.load({ env: {} }), { url, package: PACKAGE, protoPath: PROTO, logger: false });
    await app.listen();
    const definition = loadPackageDefinition(loadSync(PROTO)) as unknown as {
      archinest: { test: { v1: { TestService: ClientConstructor } } };
    };
    client = new definition.archinest.test.v1.TestService(url, ChannelCredentials.createInsecure());
  });
  afterAll(async () => {
    client.close();
    await app.close();
  });

  const call = async (sub: string): Promise<string> => {
    const metadata = new Metadata();
    metadata.set('authorization', `Bearer ${await mock.issueToken({ sub })}`);
    return new Promise((resolve, reject) => {
      client.unary({}, metadata, (error, reply) => (error === null ? resolve(reply.data) : reject(error)));
    });
  };

  it('gives each call its own caller', async () => {
    expect(await Promise.all(SUBJECTS.map(call))).toEqual(SUBJECTS);
  });
});
