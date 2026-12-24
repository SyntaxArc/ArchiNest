import { RedisConfigSection, RedisMode } from '@archinest/core';
import { Command } from 'ioredis';
import type { Cluster, Redis } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';
import { fake, fakeCluster } from '../../test/support/fake-redis.js';
import { RedisAdapter } from '../adapters/redis.adapter.js';
import { applyCommandRouting } from './command-routing.js';

const primary = { role: 'primary' } as unknown as Redis;
const replica = { role: 'replica' } as unknown as Redis;

function routed(sendCommand: (command: Command) => unknown): Cluster {
  return { options: { scaleReads: 'all' }, sendCommand } as unknown as Cluster;
}

describe('cluster command routing', () => {
  it('keeps a command marked as not read only on the primary', () => {
    const cluster = routed(() => undefined);
    applyCommandRouting(cluster, { GET: { readOnly: false } });
    const route = cluster.options.scaleReads as (nodes: Redis[], command: Command) => Redis;
    vi.spyOn(Math, 'random').mockReturnValue(0.9);

    expect(route([primary, replica], new Command('get', ['k']))).toBe(primary);
    expect(route([primary, replica], new Command('strlen', ['k']))).toBe(replica);
    vi.restoreAllMocks();
  });

  it('lets a command marked as read only use replicas', () => {
    const sent: Command[] = [];
    const cluster = routed((command) => sent.push(command));
    applyCommandRouting(cluster, { 'mymodule.read': { readOnly: true } });

    void cluster.sendCommand(new Command('MYMODULE.READ', ['k']));
    void cluster.sendCommand(new Command('mymodule.write', ['k']));

    expect(sent.map((command) => command.isReadOnly === true)).toEqual([true, false]);
  });

  it('is refused outside cluster mode', () => {
    const config = new RedisConfigSection();
    config.MODE = RedisMode.Standalone;
    const clients = { writer: fake(), reader: fake() };

    expect(() => new RedisAdapter(config, clients, { commandRouting: { get: { readOnly: false } } })).toThrow();
  });

  it('wraps the cluster client of the adapter', () => {
    const config = new RedisConfigSection();
    config.MODE = RedisMode.Cluster;
    const sendCommand = vi.fn();
    const cluster = fakeCluster([], {});
    Object.assign(cluster, { options: { scaleReads: 'master' }, sendCommand });

    new RedisAdapter(config, { writer: cluster, reader: cluster }, { commandRouting: { x: { readOnly: true } } });

    expect(Reflect.get(cluster, 'sendCommand')).not.toBe(sendCommand);
    expect(cluster.options.scaleReads).toBe('master');
  });
});
