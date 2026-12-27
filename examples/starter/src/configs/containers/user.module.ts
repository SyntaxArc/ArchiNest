import { Module } from '@nestjs/common';
import { UserV1Controller } from '../../controllers/user/v1/user.controller.js';
import { UserQueryLogic } from '../../logics/user/user-query.logic.js';
import { UserRegistrationLogic } from '../../logics/user/user-registration.logic.js';
import { UserCacheAdapter } from '../../repositories/user/adapters/user-cache.adapter.js';
import { UserDbAdapter } from '../../repositories/user/adapters/user-db.adapter.js';
import { UserRepository } from '../../repositories/user/user.repository.js';

@Module({
  controllers: [UserV1Controller],
  providers: [UserDbAdapter, UserCacheAdapter, UserRepository, UserRegistrationLogic, UserQueryLogic],
  exports: [UserRegistrationLogic, UserQueryLogic],
})
export class UserModule {}
