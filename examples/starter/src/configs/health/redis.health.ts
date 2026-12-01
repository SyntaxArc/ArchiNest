import { Injectable } from '@nestjs/common';
import { HealthIndicator } from '@archinest/observability';
import type { HealthIndicatorResult } from '@archinest/observability';
import { RedisPort } from '@archinest/redis';

const KEY = 'redis';

@Injectable()
export class RedisHealthIndicator extends HealthIndicator {
  readonly name = KEY;

  constructor(private readonly redis: RedisPort) {
    super();
  }

  async check(): Promise<HealthIndicatorResult> {
    const result = (await this.redis.check(KEY))[KEY];
    return {
      status: result?.status === 'up' ? 'up' : 'down',
      details: { mode: result?.mode },
    };
  }
}
