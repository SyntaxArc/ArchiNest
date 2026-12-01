import { describe, expect, it } from 'vitest';
import type { PrismaClientLike } from '../ports/prisma-client.port.js';
import { PrismaService } from './prisma.service.js';

function fakeClient(): { client: PrismaClientLike; calls: string[] } {
  const calls: string[] = [];
  const client: PrismaClientLike = {
    $connect: async () => {
      calls.push('connect');
    },
    $disconnect: async () => {
      calls.push('disconnect');
    },
    $transaction: () => undefined,
  };
  return { client, calls };
}

describe('PrismaService', () => {
  it('connects on module init and disconnects on shutdown', async () => {
    const { client, calls } = fakeClient();
    const service = new PrismaService(client);

    await service.onModuleInit();
    await service.onApplicationShutdown();

    expect(calls).toEqual(['connect', 'disconnect']);
  });

  it('exposes the wrapped client', () => {
    const { client } = fakeClient();

    expect(new PrismaService(client).client).toBe(client);
  });
});
