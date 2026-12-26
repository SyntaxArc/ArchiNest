import { describe, expect, it } from 'vitest';
import { commandsOver, connectionOver, fake, spy } from '../../../test/support/fake-redis.js';

describe('HashesAdapter command mapping', () => {
  it('stringifies hash values and supports both hset shapes', async () => {
    const writer = fake({ hset: async () => 1 });
    const hashes = commandsOver(connectionOver(writer));

    await hashes.hset('h', 'f', 3);
    await hashes.hset('h', { a: 1, b: 'x' });

    expect(spy(writer, 'hset')).toHaveBeenNthCalledWith(1, 'h', 'f', '3');
    expect(spy(writer, 'hset')).toHaveBeenNthCalledWith(2, 'h', { a: '1', b: 'x' });
  });

  it('skips empty multi argument calls', async () => {
    const hashes = commandsOver(connectionOver(fake()));

    expect(await hashes.hdel('h')).toBe(0);
  });
});
