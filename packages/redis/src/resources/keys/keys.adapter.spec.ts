import { CacheError, CacheUnavailableError } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { clusterConnection, connectionOver, fake, fakeCluster, spy } from '../../../test/support/fake-redis.js';
import { keySlot } from '../cluster/key-slot.js';
import { KeysAdapter } from './keys.adapter.js';

describe('KeysAdapter command mapping', () => {
  it('passes scan options', async () => {
    const reader = fake({ call: async () => ['17', ['a', 'b']] });
    const keys = new KeysAdapter(connectionOver(reader));

    expect(await keys.scan('5', { match: 'x:*', count: 50, type: 'hash' })).toEqual({ cursor: '17', items: ['a', 'b'] });
    expect(spy(reader, 'call')).toHaveBeenCalledWith('SCAN', '5', 'MATCH', 'x:*', 'COUNT', '50', 'TYPE', 'hash');
  });

  it('runs scripts through the defined commands', async () => {
    const writer = fake({
      archinestDeleteIfEquals: async () => 1,
      archinestPexpireIfEquals: async () => 0,
    });
    const keys = new KeysAdapter(connectionOver(writer));

    expect(await keys.deleteIfEquals('k', 't')).toBe(true);
    expect(await keys.pexpireIfEquals('k', 't', 50)).toBe(false);
    expect(spy(writer, 'archinestPexpireIfEquals')).toHaveBeenCalledWith('k', 't', '50');
  });

  it('skips empty multi argument calls', async () => {
    const keys = new KeysAdapter(connectionOver(fake()));

    expect(await keys.delete()).toBe(0);
  });

  it('maps failures inside scan iteration', async () => {
    const stream = {
      async *[Symbol.asyncIterator]() {
        yield ['a'];
        throw new Error('Connection is closed.');
      },
    };
    const keys = new KeysAdapter(connectionOver(fake({ scanStream: () => stream })));
    const seen: string[] = [];

    await expect(
      (async () => {
        for await (const key of keys.scanIter()) seen.push(key);
      })(),
    ).rejects.toBeInstanceOf(CacheUnavailableError);
    expect(seen).toEqual(['a']);
  });
});

describe('KeysAdapter in cluster mode', () => {
  it('splits multi key commands per slot', async () => {
    const names = ['{a}1', '{b}1', '{a}2', '{b}2'];
    expect(keySlot('{a}1')).not.toBe(keySlot('{b}1'));
    const cluster = fakeCluster([], {
      del: async (...group: string[]) => group.length,
      exists: async (...group: string[]) => group.length,
    });
    const keys = new KeysAdapter(clusterConnection(cluster));

    expect(await keys.delete(...names)).toBe(4);
    expect(await keys.exists(...names)).toBe(4);
    expect(spy(cluster, 'del')).toHaveBeenCalledTimes(2);
    expect(spy(cluster, 'del')).toHaveBeenCalledWith('{a}1', '{a}2');
  });

  it('rejects single step scan and iterates every master for scanIter', async () => {
    const stream = (found: string[]) => ({
      async *[Symbol.asyncIterator]() {
        yield found;
      },
    });
    const nodes = [fake({ scanStream: () => stream(['a']) }), fake({ scanStream: () => stream(['b', 'c']) })];
    const keys = new KeysAdapter(clusterConnection(fakeCluster(nodes)));
    const seen: string[] = [];

    await expect(keys.scan()).rejects.toBeInstanceOf(CacheError);
    for await (const key of keys.scanIter()) seen.push(key);

    expect(seen).toEqual(['a', 'b', 'c']);
  });
});
