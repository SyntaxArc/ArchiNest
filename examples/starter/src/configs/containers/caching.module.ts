import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { RedisModule } from '@archinest/redis';
import { AppConfig } from '../app.config.js';

@Module({})
export class CachingModule {
  static register(override?: DynamicModule): DynamicModule {
    return {
      module: CachingModule,
      imports: [
        override ??
          RedisModule.forRootAsync({
            inject: [AppConfig],
            useFactory: ({ CACHE }: AppConfig) => ({
              cache: {
                keyPrefix: CACHE.KEY_PREFIX,
                defaultTtlSeconds: CACHE.DEFAULT_TTL_SECONDS,
                ttlJitterRatio: CACHE.TTL_JITTER_RATIO,
              },
            }),
          }),
      ],
    };
  }
}
