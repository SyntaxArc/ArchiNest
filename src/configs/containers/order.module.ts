import { Module } from '@nestjs/common';
import { OrderV1Controller } from '@/controllers/order/v1/order.controller.js';
import { OrderLogic } from '@/logics/order/order.logic.js';
import { OrderPostgresAdapter } from '@/repositories/order/adapters/order-postgres.adapter.js';
import { OrderRepository } from '@/repositories/order/order.repository.js';
import { UserModule } from './user.module.js';

@Module({
  imports: [UserModule],
  providers: [OrderPostgresAdapter, OrderRepository, OrderLogic],
  controllers: [OrderV1Controller],
  exports: [OrderLogic],
})
export class OrderModule {}
