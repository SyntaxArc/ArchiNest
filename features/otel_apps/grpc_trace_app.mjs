import '@archinest/observability/register';
import 'reflect-metadata';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const { Controller, Get, Module } = await import('@nestjs/common');
const { NestFactory } = await import('@nestjs/core');
const { ClientProxyFactory, GrpcMethod } = await import('@nestjs/microservices');
const { firstValueFrom } = await import('rxjs');
const { BaseConfig, buildConfig } = await import('@archinest/core');
const { createGrpcApp, grpcClientOptions } = await import('@archinest/grpc');
const { ObservabilityModule, flushObservability } = await import('@archinest/observability');

const PROTO = fileURLToPath(new URL('../proto/test_service.proto', import.meta.url));
const SETUP = { package: 'archinest.test.v1', protoPath: PROTO };

function freePort() {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function decorate(type, name, decorator) {
  const descriptor = Object.getOwnPropertyDescriptor(type.prototype, name);
  decorator(type.prototype, name, descriptor);
  Object.defineProperty(type.prototype, name, descriptor);
}

class AppConfig extends BaseConfig {}
const loaded = buildConfig(AppConfig);
const received = [];

class TestController {
  unary(request, metadata) {
    received.push(...Object.keys(metadata.getMap()));
    return { data: request.data };
  }
}
decorate(TestController, 'unary', GrpcMethod('TestService', 'Unary'));
Controller()(TestController);
const observability = ObservabilityModule.forRoot({ config: loaded.OTEL, app: loaded.APP });

class GrpcModule {}
Module({ imports: [observability], controllers: [TestController] })(GrpcModule);

const url = `127.0.0.1:${await freePort()}`;
const grpcApp = await createGrpcApp(GrpcModule, loaded, { ...SETUP, url, logger: false });
await grpcApp.listen();

const client = ClientProxyFactory.create(grpcClientOptions(loaded.GRPC, { ...SETUP, url }));
const service = client.getService('TestService');

class CallController {
  async call() {
    return firstValueFrom(service.unary({ data: 'traced' }));
  }
}
decorate(CallController, 'call', Get('call'));
Controller()(CallController);
class HttpModule {}
Module({
  imports: [observability],
  controllers: [CallController],
})(HttpModule);

const httpApp = await NestFactory.create(HttpModule, { logger: false });
await httpApp.listen(0, '127.0.0.1');
const { port } = httpApp.getHttpServer().address();
const response = await fetch(`http://127.0.0.1:${port}/call`, { headers: JSON.parse(process.env.INBOUND_HEADERS ?? '{}') });
const body = await response.json();
client.close();
await httpApp.close();
await grpcApp.close();
await flushObservability();
console.log(JSON.stringify({ status: response.status, data: body.data, received }));
