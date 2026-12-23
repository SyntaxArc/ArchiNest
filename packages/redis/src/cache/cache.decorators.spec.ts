import 'reflect-metadata';
import { Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { RedisModule } from '../redis.module.js';
import { RedisMock } from '../mocks/redis.mock.js';
import { CacheEvict, CachePut, Cacheable } from './cache.decorators.js';
import { cacheKeyBuilder } from './cache-key.js';

interface User {
  id: number;
  name: string;
}

const userKey = cacheKeyBuilder('user');

@Injectable()
class UserRepository {
  calls = 0;
  readonly db = new Map<number, User>([
    [1, { id: 1, name: 'ada' }],
    [2, { id: 2, name: 'grace' }],
  ]);

  @Cacheable({ namespace: 'user', ttlSeconds: 60 })
  async findById(id: number): Promise<User | null> {
    this.calls += 1;
    return this.db.get(id) ?? null;
  }

  @Cacheable({ namespace: 'user-list', key: (page: number, filter: { active: boolean }) => [page, filter] })
  async list(page: number, filter: { active: boolean }): Promise<string[]> {
    this.calls += 1;
    return [`page-${page}-${filter.active}`];
  }

  @Cacheable({ namespace: 'user', condition: (id: number) => id > 0, unless: (user: User | null) => user === null })
  async findGuarded(id: number): Promise<User | null> {
    this.calls += 1;
    return this.db.get(id) ?? null;
  }

  @Cacheable({ ttlSeconds: () => 7, cacheNull: false })
  async defaulted(id: number): Promise<number | null> {
    this.calls += 1;
    return id > 5 ? id : null;
  }

  @Cacheable({ namespace: 'user' })
  async count(): Promise<number> {
    this.calls += 1;
    return this.db.size;
  }

  @CachePut({ namespace: 'user', key: (id: number) => id })
  async rename(id: number, name: string): Promise<User> {
    const user = { id, name };
    this.db.set(id, user);
    return user;
  }

  @CacheEvict({ namespace: 'user', key: (id: number) => id })
  async remove(id: number): Promise<void> {
    this.db.delete(id);
  }

  @CacheEvict({ namespace: 'user', allEntries: true })
  async clear(): Promise<void> {
    this.db.clear();
  }

  @CacheEvict({ namespace: 'user', resultKey: (user: User) => user.id })
  async save(user: User): Promise<User> {
    this.db.set(user.id, user);
    return user;
  }

  @CacheEvict({ pattern: (prefix: string) => `${prefix}*` })
  async dropPrefix(prefix: string): Promise<string> {
    return prefix;
  }

  @CacheEvict({ namespace: 'user', key: (id: number) => id, beforeInvocation: true })
  async failing(id: number): Promise<void> {
    throw new Error(`cannot update ${id}`);
  }

  @CacheEvict({ namespace: 'user', key: (id: number) => id })
  async failingAfter(id: number): Promise<void> {
    throw new Error(`cannot update ${id}`);
  }

  @CacheEvict({ namespace: 'user', key: (id: number) => id, condition: (id: number) => id !== 1 })
  async conditional(id: number): Promise<number> {
    return id;
  }
}

describe('cache decorators', () => {
  let repository: UserRepository;
  let redis: RedisMock;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [RedisModule.forTesting()],
      providers: [UserRepository],
    }).compile();
    repository = moduleRef.get(UserRepository);
    redis = moduleRef.get(RedisMock);
  });

  describe('@Cacheable', () => {
    it('serves repeated calls from redis', async () => {
      expect(await repository.findById(1)).toEqual({ id: 1, name: 'ada' });
      expect(await repository.findById(1)).toEqual({ id: 1, name: 'ada' });
      expect(repository.calls).toBe(1);
      expect(await redis.strings.get(userKey(1))).toBe('{"id":1,"name":"ada"}');
      expect(await redis.keys.ttl(userKey(1))).toBe(60);
    });

    it('keeps arguments apart', async () => {
      await repository.findById(1);
      await repository.findById(2);

      expect(repository.calls).toBe(2);
    });

    it('caches null results by default', async () => {
      expect(await repository.findById(99)).toBeNull();
      expect(await repository.findById(99)).toBeNull();

      expect(repository.calls).toBe(1);
    });

    it('builds the key from the key function and hashes object arguments', async () => {
      await repository.list(1, { active: true });
      await repository.list(1, { active: true });
      await repository.list(1, { active: false });

      expect(repository.calls).toBe(2);
      expect((await redis.keys.keys('user-list:1:*')).length).toBe(2);
    });

    it('honours condition and unless', async () => {
      await repository.findGuarded(-1);
      await repository.findGuarded(-1);
      await repository.findGuarded(99);
      await repository.findGuarded(99);
      await repository.findGuarded(1);
      await repository.findGuarded(1);

      expect(repository.calls).toBe(5);
      expect(await redis.keys.exists(userKey(99))).toBe(0);
      expect(await redis.keys.exists(userKey(1))).toBe(1);
    });

    it('uses a class and method namespace by default and a lazy ttl', async () => {
      await repository.defaulted(10);
      await repository.defaulted(1);
      await repository.defaulted(1);

      expect(repository.calls).toBe(3);
      expect(await redis.keys.ttl('UserRepository.defaulted:10')).toBe(7);
    });
  });

  describe('@CachePut', () => {
    it('refreshes the cached value after running the method', async () => {
      await repository.findById(1);

      const renamed = await repository.rename(1, 'lovelace');

      expect(renamed.name).toBe('lovelace');
      expect(await repository.findById(1)).toEqual({ id: 1, name: 'lovelace' });
      expect(repository.calls).toBe(1);
    });
  });

  describe('@CacheEvict', () => {
    it('removes the entry computed from the arguments', async () => {
      await repository.findById(1);
      await repository.remove(1);

      expect(await redis.keys.exists(userKey(1))).toBe(0);
      expect(await repository.findById(1)).toBeNull();
    });

    it('can clear every entry of a namespace', async () => {
      await repository.findById(1);
      await repository.findById(2);
      await repository.list(1, { active: true });

      await repository.clear();

      expect(await redis.keys.keys('user:*')).toEqual([]);
      expect((await redis.keys.keys('user-list:*')).length).toBe(1);
    });

    it('can evict by a key taken from the result', async () => {
      await repository.findById(1);

      await repository.save({ id: 1, name: 'new' });

      expect(await redis.keys.exists(userKey(1))).toBe(0);
    });

    it('can evict by pattern', async () => {
      await redis.strings.mset({ 'tmp:1': 'a', 'tmp:2': 'b', keep: 'c' });

      await repository.dropPrefix('tmp:');

      expect(await redis.keys.keys()).toEqual(['keep']);
    });

    it('evicts before the call when asked, even if it fails', async () => {
      await repository.findById(1);

      await expect(repository.failing(1)).rejects.toThrow('cannot update 1');

      expect(await redis.keys.exists(userKey(1))).toBe(0);
    });

    it('keeps the entry when the call fails and eviction runs afterwards', async () => {
      await repository.findById(1);

      await expect(repository.failingAfter(1)).rejects.toThrow('cannot update 1');

      expect(await redis.keys.exists(userKey(1))).toBe(1);
    });

    it('skips eviction when the condition is false', async () => {
      await repository.findById(1);

      await repository.conditional(1);

      expect(await redis.keys.exists(userKey(1))).toBe(1);
    });
  });

  it('keeps the method name and metadata', () => {
    expect(UserRepository.prototype.findById.name).toBe('findById');
  });

  it('fails loudly without a cache service', async () => {
    class Lonely {
      @Cacheable()
      async value(): Promise<number> {
        return 1;
      }
    }

    await expect(new Lonely().value()).rejects.toThrow('found no CacheService');
  });

  it('rejects use on a non method', () => {
    const descriptor: PropertyDescriptor = { value: 1 };

    expect(() => Cacheable()({}, 'field', descriptor)).toThrow(TypeError);
    expect(() => CachePut()({}, 'field', descriptor)).toThrow(TypeError);
    expect(() => CacheEvict()({}, 'field', descriptor)).toThrow(TypeError);
  });
});

describe('@CacheEvict with allEntries', () => {
  it.each([undefined, '/'])('removes the entry of a method without arguments, separator %s', async (separator) => {
    const moduleRef = await Test.createTestingModule({
      imports: [RedisModule.forTesting({ cache: separator === undefined ? {} : { keys: { separator } } })],
      providers: [UserRepository],
    }).compile();
    const repository = moduleRef.get(UserRepository);
    const redis = moduleRef.get(RedisMock);
    await redis.strings.set('user-list', 'kept');
    await repository.count();
    await repository.findById(1);

    await repository.clear();

    expect(await redis.keys.keys('*')).toEqual(['user-list']);
  });
});
