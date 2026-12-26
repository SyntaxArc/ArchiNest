import { describe, expect, it } from 'vitest';
import { RedisMockCommands } from '../mocks/redis-mock-commands.js';
import { RedisCommands } from './redis-commands.js';

function memberNames(prototype: object): string[] {
  const names: string[] = [];
  let current = prototype;
  while (current !== Object.prototype) {
    names.push(...Object.getOwnPropertyNames(current).filter((name) => name !== 'constructor'));
    current = Object.getPrototypeOf(current) as object;
  }
  return names;
}

describe.each([
  ['the adapter', RedisCommands.prototype],
  ['the mock', RedisMockCommands.prototype],
])('the command mixins of %s', (_, prototype) => {
  const names = memberNames(prototype);

  it('define every member once, so no mixin replaces a member of another', () => {
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
  });

  it('put the commands of every resource on one object', () => {
    expect(names).toEqual(expect.arrayContaining(['get', 'hset', 'lpush', 'sadd', 'zadd', 'xadd', 'publish', 'keys']));
    expect(names).toEqual(expect.arrayContaining(['clusterInfo', 'arset']));
  });
});
