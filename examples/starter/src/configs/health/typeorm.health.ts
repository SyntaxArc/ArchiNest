import { Injectable } from '@nestjs/common';
import { HealthIndicator } from '@archinest/observability';
import type { HealthIndicatorResult } from '@archinest/observability';
import { TypeOrmAdapter } from '@archinest/postgres-typeorm';

const KEY = 'database';

@Injectable()
export class TypeOrmHealthIndicator extends HealthIndicator {
  readonly name = KEY;

  constructor(private readonly typeorm: TypeOrmAdapter) {
    super();
  }

  async check(): Promise<HealthIndicatorResult> {
    const result = (await this.typeorm.check(KEY))[KEY];
    return {
      status: result?.status === 'up' ? 'up' : 'down',
      details: { driver: 'typeorm', ...(result?.code === undefined ? {} : { code: result.code }) },
    };
  }
}
