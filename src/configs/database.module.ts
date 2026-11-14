import { Module } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PostgresModule, buildPostgresUrl } from '@archinest/postgres-prisma';
import { PrismaClient } from '../generated/client.js';
import { AppConfig } from './app.config.js';
import { AppConfigModule } from './config.module.js';

@Module({
  imports: [
    PostgresModule.forRootAsync({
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
    }),
  ],
})
export class DatabaseModule {}
