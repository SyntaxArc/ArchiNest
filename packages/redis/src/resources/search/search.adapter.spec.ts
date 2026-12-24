import { AggregationDto, SearchQueryDto } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { adapterOver, fake, spy } from '../../../test/support/fake-redis.js';

const reply = [1, 'doc', ['title', 'redis']];

describe('search handle options', () => {
  it('measures the query and appends extra arguments', async () => {
    const client = fake({ callBuffer: async () => reply });
    const handle = adapterOver(client).searchIndex('idx');

    const result = await handle.search(SearchQueryDto.validate({ query: 'redis' }), { extraArguments: ['VERBATIM'] });

    expect(result.total).toBe(1);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(spy(client, 'callBuffer').mock.calls[0]?.at(-1)).toBe('VERBATIM');
  });

  it('returns unparsed replies from the raw methods', async () => {
    const handle = adapterOver(fake({ callBuffer: async () => reply })).searchIndex('idx');

    await expect(handle.rawSearch(SearchQueryDto.validate({ query: 'redis' }))).resolves.toBe(reply);
    await expect(handle.rawAggregate(AggregationDto.validate({ query: '*' }))).resolves.toBe(reply);
  });
});
