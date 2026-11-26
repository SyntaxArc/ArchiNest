import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import type { PrismaClientLike } from '../ports/prisma-client.port.js';

export class PrismaService<TClient extends PrismaClientLike = PrismaClientLike>
  implements OnModuleInit, OnApplicationShutdown
{
  constructor(readonly client: TClient) {}

  async onModuleInit(): Promise<void> {
    await this.client.$connect();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.client.$disconnect();
  }
}
