import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResourceExhaustedError } from '../../models/errors/resource.errors.js';
import { DeadlineExceededError } from '../../models/errors/system.errors.js';
import { InvalidArgumentError } from '../../models/errors/validation.errors.js';
import { retry } from './retry.decorator.js';
import { timeout } from './timeout.decorator.js';
import { timing } from './timing.decorator.js';

beforeEach(() => {
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('retry', () => {
  it('calls the function again until it succeeds', async () => {
    const load = vi.fn(async (id: number) => {
      if (load.mock.calls.length < 3) throw new Error('not yet');
      return id;
    });

    await expect(retry(load, { delay: 0 })(7)).resolves.toBe(7);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('gives up with a ResourceExhaustedError', async () => {
    const failing = retry(() => Promise.reject(new Error('down')), { maxRetries: 2, delay: 0, resourceType: 'rates' });

    await expect(failing()).rejects.toThrow(ResourceExhaustedError);
  });

  it('rejects impossible options at once', () => {
    expect(() => retry(async () => 1, { maxRetries: 0 })).toThrow(InvalidArgumentError);
  });
});

describe('timeout', () => {
  it('names the function that took too long', async () => {
    const waitForever = (): Promise<void> => new Promise(() => undefined);

    const error = await timeout(waitForever, 0.01)().catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(DeadlineExceededError);
    expect((error as DeadlineExceededError).details).toEqual({ timeout: 0.01, operation: 'waitForever' });
  });

  it('passes the result through', async () => {
    await expect(timeout(async (value: string) => value, 1)('a')).resolves.toBe('a');
  });
});

describe('timing', () => {
  it('logs the duration of a plain function and keeps its name', () => {
    const debug = vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    vi.spyOn(Logger, 'isLevelEnabled').mockReturnValue(true);
    function add(a: number, b: number): number {
      return a + b;
    }

    const timed = timing(add);

    expect(timed(1, 2)).toBe(3);
    expect(timed.name).toBe('add');
    expect(debug).toHaveBeenCalledWith(expect.stringMatching(/^add took \d+\.\d{4} seconds to execute\.$/));
  });
});
