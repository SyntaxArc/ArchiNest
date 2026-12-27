import { Module } from '@nestjs/common';
import { ConfigModule } from '@archinest/core';
import { HealthModule, ObservabilityModule } from '@archinest/observability';
import { TypeOrmAdapter, TypeOrmModule } from '@archinest/postgres-typeorm';
import { RedisAdapter, RedisModule } from '@archinest/redis';
import { AppConfig } from './configs/app.config.js';
import { UserModule } from './configs/containers/user.module.js';
import { User } from './models/entities/user.entity.js';

@Module({
  imports: [
    ConfigModule.forRoot(AppConfig),
    ObservabilityModule,
    TypeOrmModule.forRoot({ entities: [User] }),
    RedisModule,
    HealthModule.register({ readiness: [TypeOrmAdapter, RedisAdapter] }),
    UserModule,
  ],
})
export class AppModule {}
