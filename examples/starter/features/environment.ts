import 'reflect-metadata';
import { AfterAll, Before, BeforeAll } from '@cucumber/cucumber';
import type { INestApplication } from '@nestjs/common';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer } from '@testcontainers/redis';
import type { StartedRedisContainer } from '@testcontainers/redis';
import { AppUtils } from '@archinest/core';
import { TypeOrmAdapterPort } from '@archinest/postgres-typeorm';
import { RedisPort } from '@archinest/redis';

let postgres: StartedPostgreSqlContainer | undefined;
let redis: StartedRedisContainer | undefined;
export let app: INestApplication;

BeforeAll({ timeout: 300_000 }, async () => {
  postgres = await new PostgreSqlContainer('postgres:17-alpine').start();
  redis = await new RedisContainer('redis:8.12.2-alpine').start();
  Object.assign(process.env, {
    POSTGRES__HOST: postgres.getHost(),
    POSTGRES__PORT: String(postgres.getPort()),
    POSTGRES__USERNAME: postgres.getUsername(),
    POSTGRES__PASSWORD: postgres.getPassword(),
    POSTGRES__DATABASE: postgres.getDatabase(),
    POSTGRES__SYNCHRONIZE: 'true',
    REDIS__MASTER_HOST: redis.getHost(),
    REDIS__PORT: String(redis.getPort()),
    LOGGING__LEVEL: 'fatal',
  });
  const { AppModule } = await import('../src/app.module.js');
  app = await AppUtils.createHttpApp(AppModule);
  await app.listen(0, '127.0.0.1');
});

Before(async () => {
  await app.get(TypeOrmAdapterPort).execute('TRUNCATE TABLE users');
  await app.get(RedisPort).flushDb();
});

AfterAll({ timeout: 60_000 }, async () => {
  await app?.close();
  await Promise.all([postgres?.stop(), redis?.stop()]);
});
