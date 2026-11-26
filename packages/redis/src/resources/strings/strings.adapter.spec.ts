import { describe, expect, it } from 'vitest';
import { clusterConnection, connectionOver, fake, fakeCluster, spy } from '../../../test/support/fake-redis.js';
import { keySlot } from '../cluster/key-slot.js';
import { StringsAdapter } from './strings.adapter.js';

describe('StringsAdapter command mapping', () => {
  it('sends SET options in redis order and reports success as a boolean', async () => {
    const writer = fake({ call: async () => 'OK' });
    const strings = new StringsAdapter(connectionOver(writer));

    expect(await strings.set('k', 5, { ex: 10, nx: true })).toBe(true);
    expect(spy(writer, 'call')).toHaveBeenCalledWith('SET', 'k', '5', 'EX', 10, 'NX');
  });

  it('reports a failed NX as false', async () => {
    const strings = new StringsAdapter(connectionOver(fake({ call: async () => null })));

    expect(await strings.set('k', 'v', { nx: true })).toBe(false);
  });

  it('runs increx through the defined command', async () => {
    const writer = fake({ archinestIncrex: async () => ['3', '1'] });
    const strings = new StringsAdapter(connectionOver(writer));

    expect(await strings.increx('k', { uBound: 3, px: 100, enx: true })).toEqual([3, 1]);
    expect(spy(writer, 'archinestIncrex')).toHaveBeenCalledWith('k', '1', '', '3', '0', 'PX', '100', '1');
  });

  it('skips empty multi argument calls', async () => {
    const strings = new StringsAdapter(connectionOver(fake()));

    expect(await strings.mget()).toEqual([]);
    expect(await strings.mset({})).toBe(true);
  });
});

describe('StringsAdapter in cluster mode', () => {
  it('splits mget per slot and keeps the order', async () => {
    const names = ['{a}1', '{b}1', '{a}2', '{b}2'];
    expect(keySlot('{a}1')).not.toBe(keySlot('{b}1'));
    const cluster = fakeCluster([], { mget: async (...group: string[]) => group.map((key) => `v:${key}`) });
    const strings = new StringsAdapter(clusterConnection(cluster));

    expect(await strings.mget(...names)).toEqual(['v:{a}1', 'v:{b}1', 'v:{a}2', 'v:{b}2']);
  });
});
