import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { EntitySchema } from 'typeorm';
import { PostgresModule, buildPostgresUrl } from '@archinest/postgres-prisma';
import { TypeOrmModule } from '@archinest/postgres-typeorm';
import { orderSchema } from '@/models/entities/order/order.typeorm.js';
import { userSchema } from '@/models/entities/user/user.typeorm.js';
import { PrismaClient } from '../../generated/client.js';
import { AppConfig } from '../app.config.js';
import { AppConfigModule } from './config.module.js';
import { PersistenceDriver } from '../persistence.section.js';

function prismaWiring(): DynamicModule {
  return PostgresModule.forRootAsync({
    imports: [AppConfigModule],
    inject: [AppConfig],
    useFactory: (config: AppConfig) => ({
      client: new PrismaClient({
        adapter: new PrismaPg({
          connectionString: buildPostgresUrl(config.POSTGRES),
          max: config.POSTGRES.POOL_SIZE,
        }),
      }),
    }),
  });
}

function typeOrmWiring(): DynamicModule {
  return TypeOrmModule.forRootAsync({
    imports: [AppConfigModule],
    inject: [AppConfig],
    useFactory: (config: AppConfig) => ({
      config: config.POSTGRES,
      entities: [new EntitySchema(userSchema), new EntitySchema(orderSchema)],
    }),
  });
}

@Module({})
export class DatabaseModule {
  static register(driver: PersistenceDriver): DynamicModule {
    return {
      module: DatabaseModule,
      imports: [driver === PersistenceDriver.TypeOrm ? typeOrmWiring() : prismaWiring()],
    };
  }
}
