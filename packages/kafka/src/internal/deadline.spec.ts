import { describe, expect, it } from 'vitest';
import { ConnectionTimeoutError } from '@archinest/core';
import { retryUntil } from './deadline.js';
import { describeFailure } from './failure-description.js';

describe('retryUntil', () => {
  it('keeps the last real failure as the cause of a deadline', async () => {
    let calls = 0;
    const attempt = (): Promise<never> => {
      calls += 1;
      return calls === 1 ? Promise.reject(new Error('broker refused')) : new Promise<never>(() => undefined);
    };
    const error = await retryUntil(attempt, 150, 10).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ConnectionTimeoutError);
    expect((error as ConnectionTimeoutError).cause).toEqual(new Error('broker refused'));
  });

  it('throws the last failure when the attempts keep failing', async () => {
    await expect(retryUntil(() => Promise.reject(new Error('down')), 40, 10)).rejects.toThrow('down');
  });
});

describe('describeFailure', () => {
  it('follows aggregated errors and causes', () => {
    const error = new AggregateError([new Error('metadata failed', { cause: new TypeError('bad receiver') })], 'listing failed');
    expect(describeFailure(error)).toBe('AggregateError: listing failed <- Error: metadata failed <- TypeError: bad receiver');
  });
});
