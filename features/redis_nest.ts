import 'reflect-metadata';
import { Module } from '@nestjs/common';
import type { INestApplication, Provider, Type } from '@nestjs/common';
import { APP_FILTER, HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { DomainExceptionFilter } from '@archinest/core';
import { RedisAdapter, RedisModule, RedisPort } from '@archinest/redis';
import type { RedisModuleOptions } from '@archinest/redis';
import { containerConfig } from './redis_context.js';
import type { ScenarioContext } from './scenario_context.js';

export interface BootOptions {
  redis?: Partial<Omit<RedisModuleOptions, 'config'>>;
  providers?: Provider[];
  controllers?: Type<unknown>[];
  http?: boolean;
  configure?: (app: INestApplication) => void;
}

export async function bootRedisApp(world: ScenarioContext, options: BootOptions = {}): Promise<INestApplication> {
  const filter: Provider = {
    provide: APP_FILTER,
    useFactory: (host: HttpAdapterHost) => new DomainExceptionFilter(host),
    inject: [HttpAdapterHost],
  };

  @Module({
    imports: [RedisModule.forRoot({ config: containerConfig(), ...options.redis })],
    providers: [...(options.providers ?? []), ...(options.http === true ? [filter] : [])],
    controllers: options.controllers ?? [],
  })
  class ScenarioModule {}

  const module = await Test.createTestingModule({ imports: [ScenarioModule] }).compile();
  const app = module.createNestApplication({ logger: false });
  options.configure?.(app);
  if (options.http === true) await app.listen(0, 'localhost');
  else await app.init();
  const redis = app.get(RedisPort);
  await redis.flushDb();
  world.store('app', app);
  world.store('redis', redis);
  world.store('adapter', app.get(RedisAdapter));
  world.onCleanup(async () => {
    await redis.flushDb().catch(() => false);
    await app.close();
  });
  return app;
}
