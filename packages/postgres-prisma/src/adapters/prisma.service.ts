import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import type { CountCache, IsolationLevel } from '@archinest/core';
import type { PrismaClientLike } from '../ports/prisma-client.port.js';

export interface PrismaSettings {
  isolationLevel?: IsolationLevel;
  countThreshold?: number;
  countCache?: CountCache;
  maxItems?: number;
}

export class PrismaService<TClient extends PrismaClientLike = PrismaClientLike>
  implements OnModuleInit, OnApplicationShutdown
{
  constructor(
    readonly client: TClient,
    readonly settings: PrismaSettings = {},
  ) {}

  async onModuleInit(): Promise<void> {
    await this.client.$connect();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.client.$disconnect();
  }
}
