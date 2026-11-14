import { Module } from '@nestjs/common';
import type { DynamicModule, Type } from '@nestjs/common';
import { OrderV1Controller } from '@/controllers/order/v1/order.controller.js';
import { OrderLogic } from '@/logics/order/order.logic.js';
import { OrderPersistencePort } from '@/repositories/order/adapters/order-persistence.port.js';
import { OrderPostgresAdapter } from '@/repositories/order/adapters/order-postgres.adapter.js';
import { OrderTypeOrmAdapter } from '@/repositories/order/adapters/order-typeorm.adapter.js';
import { OrderRepository } from '@/repositories/order/order.repository.js';
import { PersistenceDriver } from '../persistence.section.js';
import { UserModule } from './user.module.js';

const ADAPTERS: Record<PersistenceDriver, Type<OrderPersistencePort>> = {
  [PersistenceDriver.Prisma]: OrderPostgresAdapter,
  [PersistenceDriver.TypeOrm]: OrderTypeOrmAdapter,
};

@Module({})
export class OrderModule {
  static register(driver: PersistenceDriver): DynamicModule {
    return {
      module: OrderModule,
      imports: [UserModule.register(driver)],
      providers: [{ provide: OrderPersistencePort, useClass: ADAPTERS[driver] }, OrderRepository, OrderLogic],
      controllers: [OrderV1Controller],
      exports: [OrderLogic],
    };
  }
}
