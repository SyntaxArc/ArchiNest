import { describe, expect, it } from 'vitest';
import { connectionOver, fake, spy } from '../../../test/support/fake-redis.js';
import { SortedSetsAdapter } from './sorted-sets.adapter.js';

describe('SortedSetsAdapter command mapping', () => {
  it('builds ZADD flags and score member pairs', async () => {
    const writer = fake({ call: async () => 2 });
    const sortedSets = new SortedSetsAdapter(connectionOver(writer));

    expect(await sortedSets.zadd('z', { a: 1, b: 2.5 }, { nx: true, ch: true })).toBe(2);
    expect(spy(writer, 'call')).toHaveBeenCalledWith('ZADD', 'z', 'NX', 'CH', '1', 'a', '2.5', 'b');
    expect(await sortedSets.zadd('z', {})).toBe(0);
  });

  it('builds ZRANGE variants and parses scores', async () => {
    const reader = fake({ call: async () => ['a', '1', 'b', '2'] });
    const sortedSets = new SortedSetsAdapter(connectionOver(reader));

    const result = await sortedSets.zrange('z', 0, -1, { desc: true, withScores: true, offset: 1, count: 5 });

    expect(result).toEqual([
      { member: 'a', score: 1 },
      { member: 'b', score: 2 },
    ]);
    expect(spy(reader, 'call')).toHaveBeenCalledWith('ZRANGE', 'z', '0', '-1', 'REV', 'LIMIT', '1', '5', 'WITHSCORES');
    await sortedSets.zrangebyscore('z', '-inf', '(3', { offset: 0, count: 2 });
    expect(spy(reader, 'call')).toHaveBeenLastCalledWith('ZRANGE', 'z', '-inf', '(3', 'BYSCORE', 'LIMIT', '0', '2');
    await sortedSets.zrevrange('z', 0, 1);
    expect(spy(reader, 'call')).toHaveBeenLastCalledWith('ZRANGE', 'z', '0', '1', 'REV');
  });

  it('builds ZUNION with weights and aggregate', async () => {
    const reader = fake({ call: async () => [] });
    const sortedSets = new SortedSetsAdapter(connectionOver(reader));

    await sortedSets.zunion({ a: 2, b: 3 }, { aggregate: 'MAX', withScores: true });
    await sortedSets.zinter(['a', 'b']);

    expect(spy(reader, 'call')).toHaveBeenNthCalledWith(1, 'ZUNION', '2', 'a', 'b', 'WEIGHTS', '2', '3', 'AGGREGATE', 'MAX', 'WITHSCORES');
    expect(spy(reader, 'call')).toHaveBeenNthCalledWith(2, 'ZINTER', '2', 'a', 'b');
  });
});
