import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { RedisModule } from '@archinest/redis';
import { AppConfig } from '../app.config.js';
import { AppConfigModule } from './config.module.js';

@Module({})
export class CachingModule {
  static register(override?: DynamicModule): DynamicModule {
    return {
      module: CachingModule,
      imports: [
        override ??
          RedisModule.forRootAsync({
            imports: [AppConfigModule],
            inject: [AppConfig],
            useFactory: (config: AppConfig) => ({
              config: config.REDIS,
              cache: {
                keyPrefix: config.CACHE.KEY_PREFIX,
                defaultTtlSeconds: config.CACHE.DEFAULT_TTL_SECONDS,
                ttlJitterRatio: config.CACHE.TTL_JITTER_RATIO,
              },
            }),
          }),
      ],
    };
  }
}
