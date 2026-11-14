import { Module } from '@nestjs/common';
import { UserV1Controller } from '@/controllers/user/v1/user.controller.js';
import { UserLogic } from '@/logics/user/user.logic.js';
import { UserPostgresAdapter } from '@/repositories/user/adapters/user-postgres.adapter.js';
import { UserRepository } from '@/repositories/user/user.repository.js';

@Module({
  providers: [UserPostgresAdapter, UserRepository, UserLogic],
  controllers: [UserV1Controller],
  exports: [UserLogic],
})
export class UserModule {}
