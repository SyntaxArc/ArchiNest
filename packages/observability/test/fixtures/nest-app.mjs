import '@archinest/observability/register';
import 'reflect-metadata';

const { Controller, Get, Module } = await import('@nestjs/common');
const { NestFactory } = await import('@nestjs/core');
const { ConfigModule } = await import('@archinest/core');
const { ObservabilityModule, StructuredLogger } = await import('@archinest/observability');

class OrdersController {
  show() {
    this.logger.log('order requested', 'OrdersController');
    return { ok: true };
  }
}
Controller('orders')(OrdersController);
const descriptor = Object.getOwnPropertyDescriptor(OrdersController.prototype, 'show');
Get(':id')(OrdersController.prototype, 'show', descriptor);

class AppModule {}
Module({
  imports: [ConfigModule.forRoot(), ObservabilityModule],
  controllers: [OrdersController],
})(AppModule);

const app = await NestFactory.create(AppModule, { logger: false });
const logger = app.get(StructuredLogger);
OrdersController.prototype.logger = logger;
app.useLogger(logger);
await app.listen(0, '127.0.0.1');
const { port } = app.getHttpServer().address();
const response = await fetch(`http://127.0.0.1:${port}/orders/5`);
console.log(JSON.stringify({ status: response.status, requestId: response.headers.get('x-request-id') }));
await app.close();
