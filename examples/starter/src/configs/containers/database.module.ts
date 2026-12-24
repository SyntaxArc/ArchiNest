import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { EntitySchema } from 'typeorm';
import { PostgresModule } from '@archinest/postgres-prisma';
import { TypeOrmModule } from '@archinest/postgres-typeorm';
import { orderSchema } from '@/models/entities/order/order.typeorm.js';
import { userSchema } from '@/models/entities/user/user.typeorm.js';
import { PrismaClient } from '../../generated/client.js';
import { PersistenceDriver } from '../persistence.section.js';

@Module({})
export class DatabaseModule {
  static register(driver: PersistenceDriver): DynamicModule {
    return {
      module: DatabaseModule,
      imports: [
        driver === PersistenceDriver.TypeOrm
          ? TypeOrmModule.forRoot({ entities: [new EntitySchema(userSchema), new EntitySchema(orderSchema)] })
          : PostgresModule.forRoot({ client: PrismaClient }),
      ],
    };
  }
}
