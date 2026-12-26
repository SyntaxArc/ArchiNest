import { describe, expect, it } from 'vitest';
import { commandsOver, connectionOver, fake } from '../../../test/support/fake-redis.js';

describe('SetsAdapter command mapping', () => {
  it('skips empty multi argument calls', async () => {
    const sets = commandsOver(connectionOver(fake()));

    expect(await sets.sadd('s')).toBe(0);
  });
});
