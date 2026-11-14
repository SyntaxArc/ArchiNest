import { Module } from '@nestjs/common';
import { PostgresModule } from '@archinest/postgres-prisma';
import { UserV1Controller } from '@/controllers/user/v1/user.controller.js';
import { UserLogic } from '@/logics/user/user.logic.js';
import { UserRepository } from '@/repositories/user/user.repository.js';

@Module({
  imports: [PostgresModule],
  providers: [UserRepository, UserLogic],
  controllers: [UserV1Controller],
  exports: [UserLogic],
})
export class UserModule {}
