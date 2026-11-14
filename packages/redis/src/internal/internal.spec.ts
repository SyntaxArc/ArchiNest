import { describe, expect, it } from 'vitest';
import { globMatcher } from './glob.js';
import { incrExArguments, parseIncrExResult, validateIncrEx } from './increx.js';
import { groupBySlot, keySlot } from './key-slot.js';
import { parseClusterNodes, parseClusterSlots, parseInfo, parseScored } from './replies.js';

describe('keySlot', () => {
  it('matches the slots documented by Redis', () => {
    expect(keySlot('foo')).toBe(12182);
    expect(keySlot('bar')).toBe(5061);
    expect(keySlot('a')).toBe(15495);
    expect(keySlot('123456789')).toBe(12739);
  });

  it('hashes only the tag between the first braces', () => {
    expect(keySlot('{user1000}.following')).toBe(keySlot('{user1000}.followers'));
    expect(keySlot('{user1000}.following')).toBe(keySlot('user1000'));
    expect(keySlot('foo{}{bar}')).toBe(keySlot('foo{}{bar}'));
    expect(keySlot('foo{}{bar}')).not.toBe(keySlot('bar'));
    expect(keySlot('foo{{bar}}zap')).toBe(keySlot('{bar'));
  });

  it('groups items by slot', () => {
    const groups = groupBySlot(['{t}a', '{t}b', 'other'], (key) => key);

    expect(groups.size).toBe(2);
    expect(groups.get(keySlot('{t}a'))).toEqual(['{t}a', '{t}b']);
  });
});

describe('globMatcher', () => {
  it('supports star, question mark and classes', () => {
    expect(globMatcher('user:*')('user:42')).toBe(true);
    expect(globMatcher('user:*')('order:42')).toBe(false);
    expect(globMatcher('h?llo')('hello')).toBe(true);
    expect(globMatcher('h?llo')('heello')).toBe(false);
    expect(globMatcher('h[ae]llo')('hallo')).toBe(true);
    expect(globMatcher('h[^e]llo')('hello')).toBe(false);
    expect(globMatcher('h[a-b]llo')('hbllo')).toBe(true);
  });

  it('treats other characters literally and honours escapes', () => {
    expect(globMatcher('a.b')('a.b')).toBe(true);
    expect(globMatcher('a.b')('axb')).toBe(false);
    expect(globMatcher('a\\*b')('a*b')).toBe(true);
    expect(globMatcher('a\\*b')('aXb')).toBe(false);
    expect(globMatcher('a[b')('a[b')).toBe(true);
    expect(globMatcher('(x)+')('(x)+')).toBe(true);
  });

  it('matches across newlines', () => {
    expect(globMatcher('a*')('a\nb')).toBe(true);
  });
});

describe('increx helpers', () => {
  it('builds the script arguments', () => {
    expect(incrExArguments({})).toEqual(['1', '', '', '0', '', '', '0']);
    expect(incrExArguments({ byInt: 3, uBound: 10, lBound: 0, saturate: true, px: 500, enx: true })).toEqual([
      '3',
      '0',
      '10',
      '1',
      'PX',
      '500',
      '1',
    ]);
    expect(incrExArguments({ byFloat: 0.5, ex: 9 })[0]).toBe('0.5');
    expect(incrExArguments({ exat: 1 }).slice(4, 6)).toEqual(['EXAT', '1']);
    expect(incrExArguments({ pxat: 2 }).slice(4, 6)).toEqual(['PXAT', '2']);
    expect(incrExArguments({ persist: true }).slice(4, 6)).toEqual(['PERSIST', '']);
  });

  it('parses the reply', () => {
    expect(parseIncrExResult(['5', '1'])).toEqual([5, 1]);
    expect(parseIncrExResult(['0.75', '0.25'])).toEqual([0.75, 0.25]);
  });

  it('rejects conflicting options', () => {
    expect(() => validateIncrEx({ byInt: 1, byFloat: 1 })).toThrow(TypeError);
    expect(() => validateIncrEx({ ex: 1, pxat: 1 })).toThrow(TypeError);
    expect(() => validateIncrEx({ persist: true, ex: 1 })).toThrow(TypeError);
    expect(() => validateIncrEx({ ex: 1, enx: true })).not.toThrow();
  });
});

describe('reply parsers', () => {
  it('reads flat and nested score replies', () => {
    expect(parseScored(['a', '1', 'b', '2.5'])).toEqual([
      { member: 'a', score: 1 },
      { member: 'b', score: 2.5 },
    ]);
    expect(
      parseScored([
        ['a', 1],
        ['b', 2.5],
      ]),
    ).toEqual([
      { member: 'a', score: 1 },
      { member: 'b', score: 2.5 },
    ]);
    expect(parseScored([])).toEqual([]);
    expect(parseScored(null)).toEqual([]);
  });

  it('reads INFO style text', () => {
    expect(parseInfo('cluster_state:ok\r\ncluster_size:3\r\n')).toEqual({ cluster_state: 'ok', cluster_size: '3' });
  });

  it('reads CLUSTER NODES', () => {
    const text = [
      'aaa 127.0.0.1:7000@17000 myself,master - 0 0 1 connected 0-5460 9000',
      'bbb 127.0.0.1:7001@17001 slave aaa 0 1 1 connected',
      'ccc 127.0.0.1:7002@17002 master - 0 1 2 connected 5461-10922 [5462->-ddd]',
      '',
    ].join('\n');

    const nodes = parseClusterNodes(text);

    expect(nodes).toHaveLength(3);
    expect(nodes[0]).toEqual({
      id: 'aaa',
      address: '127.0.0.1:7000',
      flags: ['myself', 'master'],
      master: null,
      linkState: 'connected',
      slots: [
        [0, 5460],
        [9000, 9000],
      ],
    });
    expect(nodes[1]).toMatchObject({ flags: ['slave'], master: 'aaa', slots: [] });
    expect(nodes[2]?.slots).toEqual([[5461, 10922]]);
  });

  it('reads CLUSTER SLOTS', () => {
    expect(
      parseClusterSlots([
        [0, 5460, ['127.0.0.1', 7000, 'id1'], ['127.0.0.1', 7003, 'id2']],
        [5461, 10922, ['127.0.0.1', 7001, 'id3']],
      ]),
    ).toEqual([
      {
        start: 0,
        end: 5460,
        nodes: [
          { host: '127.0.0.1', port: 7000 },
          { host: '127.0.0.1', port: 7003 },
        ],
      },
      { start: 5461, end: 10922, nodes: [{ host: '127.0.0.1', port: 7001 }] },
    ]);
    expect(parseClusterSlots('nope')).toEqual([]);
  });
});
