import { Injectable } from '@nestjs/common';
import { HealthIndicator } from '@archinest/observability';
import type { HealthIndicatorResult } from '@archinest/observability';
import { PostgresAdapter } from '@archinest/postgres-prisma';
import type { PrismaClient } from '../../generated/client.js';

@Injectable()
export class PrismaHealthIndicator extends HealthIndicator {
  readonly name = 'database';

  constructor(private readonly postgres: PostgresAdapter<PrismaClient>) {
    super();
  }

  async check(): Promise<HealthIndicatorResult> {
    await this.postgres.client.$queryRaw`SELECT 1`;
    return { status: 'up', details: { driver: 'prisma' } };
  }
}
