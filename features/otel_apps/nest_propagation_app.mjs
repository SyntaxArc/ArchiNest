import '@archinest/observability/register';
import 'reflect-metadata';

const { Controller, Get, Module } = await import('@nestjs/common');
const { NestFactory } = await import('@nestjs/core');
const { ConfigModule } = await import('@archinest/core');
const { ObservabilityModule } = await import('@archinest/observability');

class OrdersController {
  show() {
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
await app.listen(0, '127.0.0.1');
const { port } = app.getHttpServer().address();
const response = await fetch(`http://127.0.0.1:${port}/orders/5`, { headers: JSON.parse(process.env.INBOUND_HEADERS ?? '{}') });
console.log(JSON.stringify({ status: response.status }));
await app.close();
