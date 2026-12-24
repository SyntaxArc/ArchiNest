import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { TransactionRunner } from '@archinest/core';
import type { TransactionOptions } from '@archinest/core';
import { UserResponseDto } from '@/models/dtos/user/user-repository.dto.js';
import { CreateUserInputDto, DeleteUserInputDto, GetUserInputDto } from '@/models/dtos/user/v1/user-domain.dto.js';
import { UserAlreadyExistsError, UserNotFoundError } from '@/models/errors/user.errors.js';
import { UserRepository } from '@/repositories/user/user.repository.js';
import { UserLogic } from './user.logic.js';

class RecordingRunner extends TransactionRunner {
  runs = 0;

  run<T>(work: () => Promise<T>, _options?: TransactionOptions): Promise<T> {
    this.runs += 1;
    return work();
  }
}

const stored = UserResponseDto.from({
  uuid: '0d6f6a26-7c66-4b73-9c3b-6d1f0a8f3a11',
  email: 'ada@example.com',
  username: 'ada',
  createdAt: new Date('2026-01-01T00:00:00Z'),
});

const input = CreateUserInputDto.from({
  actorId: 'actor-1',
  email: 'ada@example.com',
  username: 'ada',
  password: 'correct horse battery',
});

async function build(repository: Partial<Record<keyof UserRepository, unknown>>) {
  const runner = new RecordingRunner();
  const moduleRef = await Test.createTestingModule({
    providers: [UserLogic, { provide: UserRepository, useValue: repository }, { provide: TransactionRunner, useValue: runner }],
  }).compile();
  return { logic: moduleRef.get(UserLogic), runner };
}

describe('UserLogic.createUser', () => {
  it('creates a user and returns the public fields', async () => {
    const create = vi.fn().mockResolvedValue(stored);
    const { logic, runner } = await build({
      existsByEmail: vi.fn().mockResolvedValue(false),
      existsByUsername: vi.fn().mockResolvedValue(false),
      create,
    });

    const output = await logic.createUser(input);

    expect(output.toPlain()).toEqual({
      uuid: '0d6f6a26-7c66-4b73-9c3b-6d1f0a8f3a11',
      email: 'ada@example.com',
      username: 'ada',
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    expect(runner.runs).toBe(1);
  });

  it('stores a hash and never the plain password', async () => {
    const create = vi.fn().mockResolvedValue(stored);
    const { logic } = await build({
      existsByEmail: vi.fn().mockResolvedValue(false),
      existsByUsername: vi.fn().mockResolvedValue(false),
      create,
    });

    await logic.createUser(input);

    const command = create.mock.calls[0]?.[0] as { passwordHash: string };
    expect(command.passwordHash).not.toContain('correct horse battery');
    expect(command.passwordHash.startsWith('scrypt$')).toBe(true);
  });

  it('rejects a duplicate email with a domain error', async () => {
    const { logic } = await build({ existsByEmail: vi.fn().mockResolvedValue(true) });

    await expect(logic.createUser(input)).rejects.toMatchObject({
      code: 'USER_ALREADY_EXISTS',
      httpStatus: 409,
      details: { email: 'ada@example.com' },
    });
  });

  it('rejects a duplicate username with a domain error', async () => {
    const { logic } = await build({
      existsByEmail: vi.fn().mockResolvedValue(false),
      existsByUsername: vi.fn().mockResolvedValue(true),
    });

    await expect(logic.createUser(input)).rejects.toBeInstanceOf(UserAlreadyExistsError);
  });
});

describe('UserLogic.getUser', () => {
  it('throws not found for an unknown user', async () => {
    const { logic } = await build({ findByUuid: vi.fn().mockResolvedValue(null) });

    await expect(logic.getUser(GetUserInputDto.from({ uuid: 'missing' }))).rejects.toBeInstanceOf(UserNotFoundError);
  });

  it('does not open a unit of work for a read', async () => {
    const { logic, runner } = await build({ findByUuid: vi.fn().mockResolvedValue(stored) });

    await logic.getUser(GetUserInputDto.from({ uuid: stored.uuid }));

    expect(runner.runs).toBe(0);
  });
});

describe('UserLogic.deleteUser', () => {
  it('runs atomically and fails for an unknown user', async () => {
    const { logic, runner } = await build({ delete: vi.fn().mockResolvedValue(null) });

    await expect(logic.deleteUser(DeleteUserInputDto.from({ actorId: 'a', uuid: 'missing' }))).rejects.toBeInstanceOf(
      UserNotFoundError,
    );
    expect(runner.runs).toBe(1);
  });
});
