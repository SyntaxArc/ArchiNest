import { CacheError, CacheWrongTypeError } from '@archinest/core';
import type { ChainableCommander } from 'ioredis';
import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { adapterOver, fake, spy } from '../../test/support/fake-redis.js';
import { RedisMock } from '../mocks/redis.mock.js';
import { recordedPipeline } from './ioredis-transport.js';
import { RedisWatchError } from './redis-watch.error.js';

interface Sent {
  name: string;
  args: unknown[];
}

function commander(sent: Sent[], replies: [Error | null, unknown][] | null): () => ChainableCommander {
  return () =>
    new Proxy({} as ChainableCommander, {
      get: (_, name) => {
        if (name === 'exec') return async () => replies;
        return (...args: unknown[]) => sent.push({ name: String(name), args });
      },
    });
}

describe('recorded pipeline', () => {
  it('sends the queued commands in order and maps each reply', async () => {
    const sent: Sent[] = [];
    const pipeline = recordedPipeline(
      commander(sent, [
        [null, 'OK'],
        [null, 1],
        [null, ['a', '1']],
        [null, 'PONG'],
      ]),
      new Logger(),
    );
    pipeline.set('k', 'v').expire('k', 5).zpopmin('z').call('PING');

    await expect(pipeline.exec()).resolves.toEqual([true, true, [{ member: 'a', score: 1 }], 'PONG']);
    expect(sent.map((command) => command.name)).toEqual(['call', 'expire', 'call', 'call']);
  });

  it('maps a failed reply like the adapter does', async () => {
    const failure = Object.assign(new Error('WRONGTYPE Operation against a key'), { name: 'ReplyError' });
    const pipeline = recordedPipeline(commander([], [[failure, undefined]]), new Logger());

    await expect(pipeline.get('k').exec()).rejects.toBeInstanceOf(CacheWrongTypeError);
  });

  it('reports a transaction dropped by a watched key', async () => {
    const pipeline = recordedPipeline(commander([], null), new Logger());

    await expect(pipeline.get('k').exec()).rejects.toBeInstanceOf(RedisWatchError);
  });

  it('queues commands only, so printing a pipeline sends nothing', async () => {
    const sent: Sent[] = [];
    const pipeline = recordedPipeline(commander(sent, []), new Logger());
    const print = Reflect.get(pipeline, 'toString') as () => string;

    expect(print.call(pipeline)).toBe('[object Object]');
    await expect(pipeline.exec()).resolves.toEqual([]);
    expect(sent).toEqual([]);
  });
});

describe('adapter watch', () => {
  it('watches on a dedicated connection and reuses it', async () => {
    const watcher = fake({ watch: async () => 'OK', unwatch: async () => 'OK', get: async () => '7' });
    const duplicate = vi.fn(() => watcher);
    const adapter = adapterOver(Object.assign(fake(), { duplicate }));

    for (const expected of [1, 2]) {
      await expect(adapter.watch(['a', 'b'], (watched) => watched.get('a'))).resolves.toBe('7');
      expect(spy(watcher, 'unwatch')).toHaveBeenCalledTimes(expected);
    }

    expect(duplicate).toHaveBeenCalledTimes(1);
    expect(spy(watcher, 'watch')).toHaveBeenCalledWith('a', 'b');
    await adapter.close();
  });

  it('keeps errors of the work and drops a connection that cannot unwatch', async () => {
    const watcher = fake({
      watch: async () => 'OK',
      unwatch: async () => {
        throw new Error('Connection is closed.');
      },
    });
    const adapter = adapterOver(Object.assign(fake(), { duplicate: vi.fn(() => watcher) }));
    const failure = new RangeError('not enough stock');

    await expect(adapter.watch('a', () => Promise.reject(failure))).rejects.toBe(failure);

    expect(spy(watcher, 'disconnect')).toHaveBeenCalledOnce();
    await adapter.close();
  });
});

describe('mock pipeline and watch', () => {
  it('runs the queued commands on exec and keeps the order', async () => {
    const redis = new RedisMock();
    const pipeline = redis.getPipeline().sadd('s', 'a', 'b').zadd('z', { a: 1 });

    await expect(redis.scard('s')).resolves.toBe(0);
    await expect(pipeline.exec()).resolves.toEqual([2, 1]);
  });

  it('runs the other commands when one fails', async () => {
    const redis = new RedisMock();
    await redis.set('k', 'v');
    const pipeline = redis.getPipeline().lpush('k', 'a').set('other', '1');

    await expect(pipeline.exec()).rejects.toBeInstanceOf(CacheWrongTypeError);
    await expect(redis.get('other')).resolves.toBe('1');
  });

  it('rejects call(), which it cannot run', async () => {
    await expect(new RedisMock().getPipeline().call('PING').exec()).rejects.toBeInstanceOf(CacheError);
  });

  it.each([
    ['the same value is written again', (redis: RedisMock) => redis.set('k', '1')],
    ['the key is deleted', (redis: RedisMock) => redis.delete('k')],
    ['the key gets a lifetime', (redis: RedisMock) => redis.expire('k', 10)],
  ])('drops the transaction when %s', async (_, change) => {
    const redis = new RedisMock();
    await redis.set('k', '1');

    const attempt = redis.watch('k', async (watched) => {
      await change(redis);
      return await watched.multi().set('result', 'x').exec();
    });

    await expect(attempt).rejects.toBeInstanceOf(RedisWatchError);
    await expect(redis.get('result')).resolves.toBeNull();
  });

  it('runs the commands of the mock itself inside watch, so a spy on the mock counts there', async () => {
    const redis = new RedisMock();
    vi.spyOn(redis, 'get').mockResolvedValue('spied');

    await expect(redis.watch('k', (watched) => watched.get('k'))).resolves.toBe('spied');
  });

  it('runs the transaction when the watched key did not change', async () => {
    const redis = new RedisMock();
    await redis.hset('h', 'a', '1');

    const replies = await redis.watch('h', async (watched) => {
      const current = await watched.hget('h', 'a');
      return watched.multi().hset('h', { a: Number(current) + 1 }).exec();
    });

    expect(replies).toEqual([0]);
    await expect(redis.hget('h', 'a')).resolves.toBe('2');
  });
});
