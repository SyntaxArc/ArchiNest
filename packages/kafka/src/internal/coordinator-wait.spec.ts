import { MultipleErrors, ProtocolError } from '@platformatic/kafka';
import { describe, expect, it, vi } from 'vitest';
import { backoffDelay, whenCoordinatorReady } from './coordinator-wait.js';

const notReady = new MultipleErrors('initProducerId failed 6 times.', [new ProtocolError('COORDINATOR_NOT_AVAILABLE')]);

describe('whenCoordinatorReady', () => {
  it('tries again until the coordinator answers', async () => {
    const operation = vi.fn<() => Promise<string>>().mockRejectedValueOnce(notReady).mockRejectedValueOnce(notReady).mockResolvedValue('ok');

    await expect(whenCoordinatorReady(operation, { timeoutMs: 1000, backoffMs: 1 })).resolves.toBe('ok');
    expect(operation).toHaveBeenCalledTimes(3);
  });

  it('gives up with the last failure when the time is over', async () => {
    const operation = vi.fn<() => Promise<string>>().mockRejectedValue(notReady);

    await expect(whenCoordinatorReady(operation, { timeoutMs: 20, backoffMs: 5 })).rejects.toBe(notReady);
    expect(operation.mock.calls.length).toBeGreaterThan(1);
  });

  it.each([
    ['another failure', new ProtocolError('TOPIC_AUTHORIZATION_FAILED'), false],
    ['an abandoned wait', notReady, true],
  ])('does not try again after %s', async (_name, failure, abandoned) => {
    const operation = vi.fn<() => Promise<string>>().mockRejectedValue(failure);

    await expect(whenCoordinatorReady(operation, { timeoutMs: 1000, backoffMs: 1, abandoned: () => abandoned })).rejects.toBe(failure);
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it('doubles the delay up to one second', () => {
    expect([1, 2, 3, 4, 5, 6].map((attempt) => backoffDelay(100, attempt))).toEqual([100, 200, 400, 800, 1000, 1000]);
  });
});
