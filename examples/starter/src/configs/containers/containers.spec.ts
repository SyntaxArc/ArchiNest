import 'reflect-metadata';
import { Global, Injectable, Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { TransactionRunner } from '@archinest/core';
import { RedisModule } from '@archinest/redis';
import { UserLogic } from '@/logics/user/user.logic.js';
import { OrderPersistencePort } from '@/repositories/order/adapters/order-persistence.port.js';
import { OrderPostgresAdapter } from '@/repositories/order/adapters/order-postgres.adapter.js';
import { OrderTypeOrmAdapter } from '@/repositories/order/adapters/order-typeorm.adapter.js';
import { UserPersistencePort } from '@/repositories/user/adapters/user-persistence.port.js';
import { UserPostgresAdapter } from '@/repositories/user/adapters/user-postgres.adapter.js';
import { UserTypeOrmAdapter } from '@/repositories/user/adapters/user-typeorm.adapter.js';
import { UserRepository } from '@/repositories/user/user.repository.js';
import { PersistenceDriver } from '../persistence.section.js';
import { OrderModule } from './order.module.js';
import { UserModule } from './user.module.js';

@Injectable()
class IntrudingLogic {
  constructor(readonly repository: UserRepository) {}
}

@Injectable()
class WellBehavedLogic {
  constructor(readonly users: UserLogic) {}
}

@Global()
@Module({
  providers: [{ provide: TransactionRunner, useValue: { run: <T>(work: () => Promise<T>) => work() } }],
  exports: [TransactionRunner],
})
class FakeTransactionModule {}

function consumerOf(driver: PersistenceDriver, consumer: new (...args: never[]) => unknown): DynamicModule {
  @Module({ imports: [UserModule.register(driver)], providers: [consumer as never] })
  class ConsumerModule {}
  return { module: ConsumerModule };
}

function compile(imports: DynamicModule[]) {
  return Test.createTestingModule({ imports: [FakeTransactionModule, RedisModule.forTesting(), ...imports] })
    .overrideProvider(UserPersistencePort)
    .useValue({})
    .compile();
}

describe.each(Object.values(PersistenceDriver))('UserModule encapsulation [%s]', (driver) => {
  it('lets another module inject UserLogic', async () => {
    const moduleRef = await compile([consumerOf(driver, WellBehavedLogic)]);

    expect(moduleRef.get(WellBehavedLogic).users).toBeInstanceOf(UserLogic);
  });

  it('refuses to let another module inject UserRepository', async () => {
    await expect(compile([consumerOf(driver, IntrudingLogic)])).rejects.toThrow(
      /dependencies of the IntrudingLogic[\s\S]*UserRepository/,
    );
  });
});

describe('Persistence driver selection', () => {
  it('binds the Prisma adapters by default', () => {
    const user = UserModule.register(PersistenceDriver.Prisma).providers;
    const order = OrderModule.register(PersistenceDriver.Prisma).providers;

    expect(user).toContainEqual({ provide: UserPersistencePort, useClass: UserPostgresAdapter });
    expect(order).toContainEqual({ provide: OrderPersistencePort, useClass: OrderPostgresAdapter });
  });

  it('binds the TypeORM adapters when asked', () => {
    const user = UserModule.register(PersistenceDriver.TypeOrm).providers;
    const order = OrderModule.register(PersistenceDriver.TypeOrm).providers;

    expect(user).toContainEqual({ provide: UserPersistencePort, useClass: UserTypeOrmAdapter });
    expect(order).toContainEqual({ provide: OrderPersistencePort, useClass: OrderTypeOrmAdapter });
  });
});
