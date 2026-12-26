import { RedisConfigSection, RedisMode } from '@archinest/core';
import { Cluster } from 'ioredis';
import type { Redis } from 'ioredis';
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { Logger } from '@nestjs/common';
import { RedisAdapter } from '../../src/adapters/redis.adapter.js';
import { RedisCommands } from '../../src/adapters/redis-commands.js';
import { RedisConnection } from '../../src/internal/connection.js';

export type Handler = (...args: any[]) => unknown;

export function spy(client: object, name: string): Mock {
  return (client as unknown as Record<string, Mock>)[name] as Mock;
}

export function fake(overrides: Record<string, Handler> = {}): Redis {
  const base: Record<string, unknown> = {
    status: 'ready',
    on: vi.fn(),
    defineCommand: vi.fn(),
    quit: vi.fn(async () => 'OK'),
    disconnect: vi.fn(),
    connect: vi.fn(async () => undefined),
    call: vi.fn(async () => 'OK'),
  };
  return Object.assign(base, Object.fromEntries(Object.entries(overrides).map(([name, handler]) => [name, vi.fn(handler)]))) as unknown as Redis;
}

export function replyError(message: string): Error {
  return Object.assign(new Error(message), { name: 'ReplyError' });
}

export function fakeCluster(nodes: Redis[], overrides: Record<string, Handler> = {}): Cluster {
  const cluster = Object.create(Cluster.prototype) as Cluster;
  return Object.assign(cluster, fake({ nodes: () => nodes, ...overrides }), { nodes: () => nodes }) as unknown as Cluster;
}

export function connectionOver(writer: Redis, reader: Redis = writer): RedisConnection {
  return new RedisConnection({ writer, reader });
}

export function clusterConnection(cluster: Cluster): RedisConnection {
  return new RedisConnection({ writer: cluster, reader: cluster });
}

export function commandsOver(connection: RedisConnection): RedisCommands {
  return new RedisCommands(connection, new Logger(RedisCommands.name));
}

export function adapterOver(writer: Redis, reader: Redis = writer, config = new RedisConfigSection()): RedisAdapter {
  return new RedisAdapter(config, { writer, reader });
}

export function clusterAdapter(cluster: Cluster): RedisAdapter {
  const config = new RedisConfigSection();
  config.MODE = RedisMode.Cluster;
  return new RedisAdapter(config, { writer: cluster, reader: cluster });
}
