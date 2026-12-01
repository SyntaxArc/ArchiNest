import { describe, expect, it } from 'vitest';
import { connectionOver, fake } from '../../../test/support/fake-redis.js';
import { SetsAdapter } from './sets.adapter.js';

describe('SetsAdapter command mapping', () => {
  it('skips empty multi argument calls', async () => {
    const sets = new SetsAdapter(connectionOver(fake()));

    expect(await sets.sadd('s')).toBe(0);
  });
});
