import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeleteUserCommandDto, GetUserByUuidQueryDto } from '@/models/dtos/user/user-repository.dto.js';
import { User } from '@/models/entities/user/user.entity.js';
import { UserCacheAdapter } from './adapters/user-cache.adapter.js';
import { UserPersistencePort } from './adapters/user-persistence.port.js';
import { UserRepository } from './user.repository.js';

const UUID = '0d6f6a26-7c66-4b73-9c3b-6d1f0a8f3a11';
const row = {
  uuid: UUID,
  email: 'ada@example.com',
  username: 'ada',
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  deletedAt: null,
};

const calls: string[] = [];
const persistence = {
  findActiveByUuid: vi.fn(),
  markDeleted: vi.fn(),
};
const cache = {
  remember: vi.fn(),
  evict: vi.fn(),
};

let repository: UserRepository;

beforeEach(async () => {
  calls.length = 0;
  persistence.findActiveByUuid.mockReset().mockResolvedValue(User.fromRow(row));
  persistence.markDeleted
    .mockReset()
    .mockImplementation(async () => {
      calls.push('markDeleted');
      return User.fromRow({ ...row, deletedAt: new Date() });
    });
  cache.remember.mockReset().mockImplementation((_uuid: string, load: () => Promise<unknown>) => load());
  cache.evict.mockReset().mockImplementation(async () => {
    calls.push('evict');
  });
  const moduleRef = await Test.createTestingModule({
    providers: [
      UserRepository,
      { provide: UserPersistencePort, useValue: persistence },
      { provide: UserCacheAdapter, useValue: cache },
    ],
  }).compile();
  repository = moduleRef.get(UserRepository);
});

describe('UserRepository.findByUuid', () => {
  it('reads through the cache keyed by uuid and maps the entity to a response', async () => {
    const result = await repository.findByUuid(GetUserByUuidQueryDto.from({ uuid: UUID }));

    expect(cache.remember).toHaveBeenCalledWith(UUID, expect.any(Function));
    expect(result?.toPlain()).toEqual({
      uuid: UUID,
      email: 'ada@example.com',
      username: 'ada',
      createdAt: row.createdAt,
    });
  });

  it('answers from the cache without asking persistence', async () => {
    cache.remember.mockResolvedValue(null);

    await repository.findByUuid(GetUserByUuidQueryDto.from({ uuid: UUID }));

    expect(persistence.findActiveByUuid).not.toHaveBeenCalled();
  });
});

describe('UserRepository.delete', () => {
  it('evicts after the row is marked deleted', async () => {
    await repository.delete(DeleteUserCommandDto.from({ uuid: UUID }));

    expect(calls).toEqual(['markDeleted', 'evict']);
    expect(cache.evict).toHaveBeenCalledWith(UUID);
  });

  it('keeps the cache when persistence fails', async () => {
    persistence.markDeleted.mockRejectedValue(new Error('database down'));

    await expect(repository.delete(DeleteUserCommandDto.from({ uuid: UUID }))).rejects.toThrow('database down');

    expect(cache.evict).not.toHaveBeenCalled();
  });
});
