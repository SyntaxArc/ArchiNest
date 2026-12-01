import { Module } from '@nestjs/common';
import type { DynamicModule, Type } from '@nestjs/common';
import { Public } from '@archinest/keycloak';
import { HealthModule } from '@archinest/observability';
import type { HealthIndicator } from '@archinest/observability';
import { PrismaHealthIndicator } from '../health/prisma.health.js';
import { RedisHealthIndicator } from '../health/redis.health.js';
import { TypeOrmHealthIndicator } from '../health/typeorm.health.js';
import { PersistenceDriver } from '../persistence.section.js';

const DATABASE_INDICATORS: Record<PersistenceDriver, Type<HealthIndicator>> = {
  [PersistenceDriver.Prisma]: PrismaHealthIndicator,
  [PersistenceDriver.TypeOrm]: TypeOrmHealthIndicator,
};

@Module({})
export class ProbesModule {
  static register(driver: PersistenceDriver): DynamicModule {
    const health = HealthModule.register({
      liveness: [],
      readiness: [DATABASE_INDICATORS[driver], RedisHealthIndicator],
      timeoutMs: 3000,
    });
    for (const controller of health.controllers ?? []) Public()(controller);
    return health;
  }
}
