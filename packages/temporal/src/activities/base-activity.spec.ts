import { ApplicationFailure } from '@temporalio/common';
import { MockActivityEnvironment } from '@temporalio/testing';
import { describe, expect, it } from 'vitest';
import { ConnectionTimeoutError, NotFoundError } from '@archinest/core';
import type { TransactionRunner } from '@archinest/core';
import { AtomicActivity, BaseActivity } from './base-activity.js';
import { stableJson } from './stable-json.js';

class FailingActivity extends BaseActivity<Error, never> {
  protected doExecute(failure: Error): Promise<never> {
    return Promise.reject(failure);
  }
}

class CountingActivity extends BaseActivity<{ id: string }, number> {
  calls = 0;
  private readonly cache = new Map<string, number>();

  protected doExecute(): Promise<number> {
    this.calls += 1;
    return Promise.resolve(this.calls);
  }

  protected override isCacheable(): boolean {
    return true;
  }

  protected override getFromCache(key: string): number | undefined {
    return this.cache.get(key);
  }

  protected override storeInCache(key: string, result: number): void {
    this.cache.set(key, result);
  }
}

class TransactionalActivity extends AtomicActivity<string, string> {
  protected doExecute(value: string): Promise<string> {
    return Promise.resolve(value);
  }
}

const run = <T, R>(activity: BaseActivity<T, R>, input: T): Promise<R> =>
  new MockActivityEnvironment().run(activity.asActivity(), input);

describe('BaseActivity', () => {
  it('turns a client error into a non retryable failure', async () => {
    const failure = await run(new FailingActivity(), new NotFoundError()).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApplicationFailure);
    expect(failure).toHaveProperty('nonRetryable', true);
  });

  it('keeps a transient error so Temporal retries it', async () => {
    const transient = new ConnectionTimeoutError();

    await expect(run(new FailingActivity(), transient)).rejects.toBe(transient);
  });

  it('answers a repeated input from the cache', async () => {
    const activity = new CountingActivity();

    await run(activity, { id: 'one' });

    await expect(run(activity, { id: 'one' })).resolves.toBe(1);
    expect(activity.calls).toBe(1);
  });

  it('runs an atomic activity inside the transaction', async () => {
    const steps: string[] = [];
    const activity = new TransactionalActivity({
      run: async (operation) => {
        steps.push('begin');
        const result = await operation();
        steps.push('commit');
        return result;
      },
    });

    await expect(run(activity, 'done')).resolves.toBe('done');
    expect(steps).toEqual(['begin', 'commit']);
  });
});

describe('stableJson', () => {
  it('does not depend on the order of the keys', () => {
    expect(stableJson({ b: 1, a: [null, new Date(0)] })).toBe('{"a": [null, "1970-01-01T00:00:00.000Z"], "b": 1}');
  });

  it('copies an atomic activity onto another transaction runner', async () => {
    const used: string[] = [];
    const runner = (name: string): TransactionRunner => ({
      run: (operation) => {
        used.push(name);
        return operation();
      },
    });
    const original = new TransactionalActivity(runner('default'));
    const copy = original.withTransactionRunner(runner('reports'));

    await run(copy, 'a');
    await run(original, 'b');

    expect(copy).toBeInstanceOf(TransactionalActivity);
    expect(used).toEqual(['reports', 'default']);
  });
});
