import { describe, expect, it } from 'vitest';
import { connectionOver, fake, spy } from '../../test/support/fake-redis.js';
import { KeysAdapter } from '../resources/keys/keys.adapter.js';
import { ListsAdapter } from '../resources/lists/lists.adapter.js';
import { SetsAdapter } from '../resources/sets/sets.adapter.js';
import { SortedSetsAdapter } from '../resources/sorted-sets/sorted-sets.adapter.js';
import { StringsAdapter } from '../resources/strings/strings.adapter.js';

function writerReturning(reply: unknown) {
  const writer = fake({ call: async () => reply });
  return { writer, connection: connectionOver(writer), sent: () => spy(writer, 'call').mock.lastCall };
}

describe('Redis 8 command arguments', () => {
  it('builds member expiry commands', async () => {
    const { connection, sent } = writerReturning(1);
    const sets = new SetsAdapter(connection);

    expect(await sets.saddex('s', ['a', 'b'], { mnx: true, ex: 60 })).toBe(true);
    expect(sent()).toEqual(['SADDEX', 's', 'MNX', 'EX', '60', 'MEMBERS', '2', 'a', 'b']);
  });

  it('builds member expiry conditions and counts', async () => {
    const { connection, sent } = writerReturning([1]);
    const sets = new SetsAdapter(connection);

    expect(await sets.spexpire('s', 500, ['a'], { lt: true })).toEqual([1]);
    expect(sent()).toEqual(['SPEXPIRE', 's', '500', 'LT', 'MEMBERS', '1', 'a']);
    await sets.sunioncard(['a', 'b'], { approx: true, limit: 2 });
    expect(sent()).toEqual(['SUNIONCARD', '2', 'a', 'b', 'APPROX', 'LIMIT', '2']);
  });

  it('builds sorted set and list moves', async () => {
    const { connection, sent } = writerReturning(null);
    const sortedSets = new SortedSetsAdapter(connection);

    expect(await sortedSets.zmove('a', 'b', { min: '-inf', max: 5 }, { count: 3 })).toBeNull();
    expect(sent()).toEqual(['ZMOVE', 'a', 'b', 'BYSCORE', '-inf', '5', 'COUNT', '3']);
    await sortedSets.zmovemember('a', 'b', ['m'], { xx: true });
    expect(sent()).toEqual(['ZMOVEMEMBER', 'a', 'b', 'XX', 'MEMBERS', '1', 'm']);
    await new ListsAdapter(connection).lmovem('a', 'b', 'LEFT', 'RIGHT', { count: 2, ordering: 'OBO', exactly: true });
    expect(sent()).toEqual(['LMOVEM', 'a', 'b', 'LEFT', 'RIGHT', 'EXACTLY', '2', 'OBO']);
  });

  it('builds bit range and blessing commands', async () => {
    const { connection, sent } = writerReturning([1]);

    await new StringsAdapter(connection).bitRangeIntArray('k', 0, -1, { unit: 'BIT', limit: 2, zeros: true });
    expect(sent()).toEqual(['BITRANGEINTARRAY', 'k', '0', '-1', 'BIT', 'LIMIT', '2', 'ZEROS']);
    await new KeysAdapter(connection).blessGet('k');
    expect(sent()).toEqual(['BLESS', 'GET', 'k']);
  });
});
