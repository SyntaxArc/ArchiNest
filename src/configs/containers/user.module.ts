import { Module } from '@nestjs/common';
import type { DynamicModule, Type } from '@nestjs/common';
import { UserV1Controller } from '@/controllers/user/v1/user.controller.js';
import { UserLogic } from '@/logics/user/user.logic.js';
import { UserCacheAdapter } from '@/repositories/user/adapters/user-cache.adapter.js';
import { UserPersistencePort } from '@/repositories/user/adapters/user-persistence.port.js';
import { UserPostgresAdapter } from '@/repositories/user/adapters/user-postgres.adapter.js';
import { UserTypeOrmAdapter } from '@/repositories/user/adapters/user-typeorm.adapter.js';
import { UserRepository } from '@/repositories/user/user.repository.js';
import { PersistenceDriver } from '../persistence.section.js';

const ADAPTERS: Record<PersistenceDriver, Type<UserPersistencePort>> = {
  [PersistenceDriver.Prisma]: UserPostgresAdapter,
  [PersistenceDriver.TypeOrm]: UserTypeOrmAdapter,
};

@Module({})
export class UserModule {
  static register(driver: PersistenceDriver): DynamicModule {
    return {
      module: UserModule,
      providers: [
        { provide: UserPersistencePort, useClass: ADAPTERS[driver] },
        UserCacheAdapter,
        UserRepository,
        UserLogic,
      ],
      controllers: [UserV1Controller],
      exports: [UserLogic],
    };
  }
}
