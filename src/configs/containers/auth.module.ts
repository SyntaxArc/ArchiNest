import { Module } from '@nestjs/common';
import { AuthV1Controller } from '@/controllers/auth/v1/auth.controller.js';
import { AuthLogic } from '@/logics/auth/auth.logic.js';
import { AuthKeycloakAdapter } from '@/repositories/auth/adapters/auth-keycloak.adapter.js';
import { AuthRepository } from '@/repositories/auth/auth.repository.js';

@Module({
  providers: [AuthKeycloakAdapter, AuthRepository, AuthLogic],
  controllers: [AuthV1Controller],
  exports: [AuthLogic],
})
export class AuthModule {}
