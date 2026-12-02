import { RedisConfigSection, RedisMode } from '@archinest/core';
import { RedisAdapter, RedisMock } from '@archinest/redis';
import type { RedisPort } from '@archinest/redis';
import { ContainerManager } from './test_containers.js';
import type { ScenarioContext } from './scenario_context.js';

export type AdapterKind = 'mock' | 'container' | 'cluster';

export function containerConfig(database = 0): RedisConfigSection {
  const redis = ContainerManager.get('redis');
  const config = new RedisConfigSection();
  config.HOST = redis.host;
  config.PORT = redis.port;
  config.DATABASE = database;
  return config;
}

export function clusterConfig(): RedisConfigSection {
  const config = new RedisConfigSection();
  config.MODE = RedisMode.Cluster;
  config.CLUSTER_NODES = ContainerManager.get('redis-cluster').nodes;
  config.CLUSTER_READ_FROM_REPLICAS = false;
  return config;
}

export function splitList(text: string): string[] {
  return text.split(',').map((item) => item.trim()).filter((item) => item !== '');
}

export function parseMapping(text: string): Record<string, string> {
  return Object.fromEntries(
    splitList(text).map((pair) => {
      const separator = pair.indexOf('=');
      return [pair.slice(0, separator), pair.slice(separator + 1)];
    }),
  );
}

export async function connectAdapter(
  world: ScenarioContext,
  kind: string,
  configure?: (config: RedisConfigSection) => void,
): Promise<RedisPort> {
  if (kind !== 'mock' && kind !== 'container' && kind !== 'cluster') throw new Error(`unknown adapter type "${kind}"`);
  const config = kind === 'container' ? containerConfig() : kind === 'cluster' ? clusterConfig() : new RedisConfigSection();
  configure?.(config);
  if (kind === 'mock') {
    const mock = new RedisMock({ config });
    world.store('redis', mock);
    world.store('mock', mock);
    return mock;
  }
  const adapter = new RedisAdapter(config);
  await adapter.connect();
  await adapter.flushDb();
  world.store('redis', adapter);
  world.store('adapter', adapter);
  world.onCleanup(async () => {
    await adapter.flushDb().catch(() => false);
    await adapter.close();
  });
  return adapter;
}

export function redisOf(world: ScenarioContext): RedisPort {
  return world.require<RedisPort>('redis');
}

export function mockOf(world: ScenarioContext): RedisMock {
  return world.require<RedisMock>('mock');
}

export function adapterOf(world: ScenarioContext): RedisAdapter {
  return world.require<RedisAdapter>('adapter');
}

export function setResult(world: ScenarioContext, value: unknown): void {
  world.store('result', value);
}

export function resultOf<T>(world: ScenarioContext): T {
  return world.require<T>('result');
}

export async function attempt(world: ScenarioContext, action: () => Promise<unknown>): Promise<void> {
  try {
    setResult(world, await action());
    world.store('error', undefined);
  } catch (error) {
    world.store('error', error);
  }
}

export function unreachableAdapter(world: ScenarioContext): RedisAdapter {
  const config = containerConfig();
  config.PORT = 1;
  config.SOCKET_TIMEOUT = 0.3;
  const adapter = new RedisAdapter(config);
  world.onCleanup(() => adapter.close());
  return adapter;
}
