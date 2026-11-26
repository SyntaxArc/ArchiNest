import { describe, expect, it } from 'vitest';
import { groupBySlot, keySlot } from './key-slot.js';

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
