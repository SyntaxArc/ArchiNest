import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { RedisMock, RedisModule } from '@archinest/redis';
import { UserResponseDto } from '@/models/dtos/user/user-repository.dto.js';
import { UserCacheAdapter } from './user-cache.adapter.js';

const UUID = '0d6f6a26-7c66-4b73-9c3b-6d1f0a8f3a11';
const CREATED_AT = new Date('2026-01-01T00:00:00Z');
const PATTERN = 'test:user*';

const user = UserResponseDto.from({ uuid: UUID, email: 'ada@example.com', username: 'ada', createdAt: CREATED_AT });

let redis: RedisMock;
let adapter: UserCacheAdapter;
let load: Mock<() => Promise<UserResponseDto | null>>;

beforeEach(async () => {
  redis = new RedisMock();
  load = vi.fn<() => Promise<UserResponseDto | null>>().mockResolvedValue(user);
  const moduleRef = await Test.createTestingModule({
    imports: [RedisModule.forTesting({ mock: redis, cache: { keyPrefix: 'test:', defaultTtlSeconds: 60 } })],
    providers: [UserCacheAdapter],
  }).compile();
  adapter = moduleRef.get(UserCacheAdapter);
});

describe('UserCacheAdapter.remember', () => {
  it('loads once and serves the next read from the cache', async () => {
    const first = await adapter.remember(UUID, load);
    const second = await adapter.remember(UUID, load);

    expect(load).toHaveBeenCalledTimes(1);
    expect(second?.toPlain()).toEqual(first?.toPlain());
    expect(await redis.keys.keys(PATTERN)).toHaveLength(1);
  });

  it('returns a real Date and a DTO from a cached entry', async () => {
    await adapter.remember(UUID, load);

    const cached = await adapter.remember(UUID, load);

    expect(cached).toBeInstanceOf(UserResponseDto);
    expect(cached?.createdAt).toBeInstanceOf(Date);
    expect(cached?.createdAt).toEqual(CREATED_AT);
  });

  it('does not cache a missing user', async () => {
    load.mockResolvedValue(null);

    expect(await adapter.remember(UUID, load)).toBeNull();
    expect(await adapter.remember(UUID, load)).toBeNull();

    expect(load).toHaveBeenCalledTimes(2);
    expect(await redis.keys.keys(PATTERN)).toHaveLength(0);
  });

  it('reloads after the entry expires', async () => {
    await adapter.remember(UUID, load);

    redis.advanceTime(61_000);
    await adapter.remember(UUID, load);

    expect(load).toHaveBeenCalledTimes(2);
  });

  it('stores only the public fields', async () => {
    await adapter.remember(UUID, load);

    const [key] = await redis.keys.keys(PATTERN);

    expect(JSON.parse((await redis.strings.get(key as string)) as string)).toEqual({
      uuid: UUID,
      email: 'ada@example.com',
      username: 'ada',
      createdAt: CREATED_AT.toISOString(),
    });
  });

  it('does not cache a failed load', async () => {
    load.mockRejectedValueOnce(new Error('database down'));

    await expect(adapter.remember(UUID, load)).rejects.toThrow('database down');

    expect(await redis.keys.keys(PATTERN)).toHaveLength(0);
    expect((await adapter.remember(UUID, load))?.uuid).toBe(UUID);
  });
});

describe('UserCacheAdapter.evict', () => {
  it('removes the entry so the next read reloads', async () => {
    await adapter.remember(UUID, load);

    await adapter.evict(UUID);

    expect(await redis.keys.keys(PATTERN)).toHaveLength(0);
    await adapter.remember(UUID, load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('leaves other users cached', async () => {
    const other = '6f1b0d2e-3c4a-4b5d-8e9f-0a1b2c3d4e5f';
    await adapter.remember(UUID, load);
    await adapter.remember(other, load);

    await adapter.evict(UUID);

    expect(await redis.keys.keys(PATTERN)).toHaveLength(1);
  });
});
