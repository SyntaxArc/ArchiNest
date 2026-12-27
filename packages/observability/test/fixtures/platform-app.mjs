if (process.env.APP_REGISTER !== '0') await import('@archinest/observability/register');
await import('reflect-metadata');

const { BadRequestException, Body, Controller, Get, Inject, Injectable, Module, Param, Post, Sse } = await import('@nestjs/common');
const { HttpAdapterHost, NestFactory } = await import('@nestjs/core');
const { ApplicationExceptionFilter, ConfigModule, NotFoundError, SseErrorInterceptor } = await import('@archinest/core');
const { CountCalls, HealthModule, MeasureDuration, ObservabilityModule, RequestContext, StructuredLogger, TraceSpan } = await import(
  '@archinest/observability'
);
const { Observable } = await import('rxjs');
const { decorated, dependency, method, parameter, untilToldToClose } = await import('./decorate.mjs');

const platform = process.env.APP_PLATFORM ?? 'express';
const peer = process.env.APP_PEER ?? '';

class OrdersService {
  constructor(logger, context) {
    this.logger = logger;
    this.context = context;
  }

  async load(id) {
    this.logger.log(`loading order ${id}`, 'OrdersService');
    return { id, requestId: this.context.requestId ?? null };
  }
}
decorated(OrdersService, Injectable());
dependency(OrdersService, 0, Inject(StructuredLogger));
dependency(OrdersService, 1, Inject(RequestContext));
method(OrdersService, 'load', TraceSpan({ captureArgs: ['id'] }), MeasureDuration(), CountCalls());

class OrdersController {
  constructor(service, context) {
    this.service = service;
    this.context = context;
  }

  create(body) {
    return { received: body, requestId: this.context.requestId ?? null };
  }

  missing() {
    throw new NotFoundError({ resourceType: 'order' });
  }

  boom() {
    throw new Error('boom happened');
  }

  bad() {
    throw new BadRequestException('bad input');
  }

  events() {
    return new Observable((subscriber) => {
      let sent = 0;
      const timer = setInterval(() => {
        sent += 1;
        subscriber.next({ data: { sent } });
        if (sent === 3) {
          clearInterval(timer);
          subscriber.complete();
        }
      }, 10);
      return () => clearInterval(timer);
    });
  }

  streamFail() {
    return new Observable((subscriber) => {
      subscriber.next({ data: { sent: 1 } });
      const timer = setTimeout(() => subscriber.error(new NotFoundError({ resourceType: 'stream' })), 10);
      return () => clearTimeout(timer);
    });
  }

  async outbound() {
    const response = await fetch(`${peer}/peer`);
    return { peer: response.status };
  }

  show(id) {
    return this.service.load(id);
  }
}
decorated(OrdersController, Controller('orders'));
dependency(OrdersController, 0, Inject(OrdersService));
dependency(OrdersController, 1, Inject(RequestContext));
method(OrdersController, 'missing', Get('missing'));
method(OrdersController, 'boom', Get('boom'));
method(OrdersController, 'bad', Get('bad'));
method(OrdersController, 'events', Sse('events'));
method(OrdersController, 'streamFail', Sse('stream-fail'));
method(OrdersController, 'outbound', Get('outbound'));
method(OrdersController, 'show', Get(':id'));
parameter(OrdersController, 'show', 0, Param('id'));
method(OrdersController, 'create', Post());
parameter(OrdersController, 'create', 0, Body());

class AppModule {}
decorated(
  AppModule,
  Module({
    imports: [ConfigModule.forRoot(), ObservabilityModule, HealthModule.register({})],
    controllers: platform === 'context' ? [] : [OrdersController],
    providers: [OrdersService],
  }),
);

const say = (line) => process.stdout.write(`${line}\n`);

async function createHttpApp() {
  if (platform !== 'fastify') return NestFactory.create(AppModule, { logger: false });
  const { FastifyAdapter } = await import('@nestjs/platform-fastify');
  return NestFactory.create(AppModule, new FastifyAdapter(), { logger: false });
}

if (platform === 'context') {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  app.useLogger(app.get(StructuredLogger));
  say(`RESULT ${JSON.stringify(await app.get(OrdersService).load('7'))}`);
  say('LISTEN 0');
  await untilToldToClose();
  await app.close();
} else {
  const app = await createHttpApp();
  app.useLogger(app.get(StructuredLogger));
  if (process.env.APP_FILTERS === '1') {
    app.useGlobalFilters(new ApplicationExceptionFilter(app.get(HttpAdapterHost), {}));
    app.useGlobalInterceptors(new SseErrorInterceptor({}));
  }
  await app.listen(0, '127.0.0.1');
  say(`LISTEN ${app.getHttpServer().address().port}`);
  await untilToldToClose();
  await app.close();
}
say('CLOSED');
