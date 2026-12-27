import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TypeOrmModule } from '@archinest/postgres-typeorm';
import { RedisMock, RedisModule } from '@archinest/redis';
import { UserModule } from '../src/configs/containers/user.module.js';
import { UserQueryLogic } from '../src/logics/user/user-query.logic.js';
import { UserRegistrationLogic } from '../src/logics/user/user-registration.logic.js';
import { UserRegistrationInputDto, UserSearchInputDto } from '../src/models/dtos/user/v1/user-domain.dto.js';
import { UserDbAdapter } from '../src/repositories/user/adapters/user-db.adapter.js';

const ada = UserRegistrationInputDto.from({ username: 'ada', email: 'ada@example.com' });
const grace = UserRegistrationInputDto.from({ username: 'grace', email: 'grace@example.com' });

let moduleRef: TestingModule;
let registration: UserRegistrationLogic;
let query: UserQueryLogic;

beforeEach(async () => {
  moduleRef = await Test.createTestingModule({
    imports: [TypeOrmModule.forTesting(), RedisModule.forTesting(), UserModule],
  }).compile();
  registration = moduleRef.get(UserRegistrationLogic);
  query = moduleRef.get(UserQueryLogic);
});

afterEach(async () => {
  await moduleRef.close();
});

describe('user registration', () => {
  it('registers a user', async () => {
    const user = await registration.registerUser(ada);

    expect(user.toPlain()).toEqual({ uuid: expect.any(String), username: 'ada', email: 'ada@example.com' });
  });

  it('rejects a username that is taken', async () => {
    await registration.registerUser(ada);

    await expect(registration.registerUser(ada)).rejects.toMatchObject({ code: 'USER_ALREADY_EXISTS', httpStatus: 409 });
  });
});

describe('user queries', () => {
  it('reads a user and caches it', async () => {
    const { uuid } = await registration.registerUser(ada);

    const user = await query.getUser(uuid);

    expect(user.username).toBe('ada');
    expect(await moduleRef.get(RedisMock).get(`user:${uuid}`)).toBe(JSON.stringify(user));
  });

  it('reads a user from the cache the second time', async () => {
    const { uuid } = await registration.registerUser(ada);
    const read = vi.spyOn(moduleRef.get(UserDbAdapter), 'getUserByUuid');

    const first = await query.getUser(uuid);
    const second = await query.getUser(uuid);

    expect(second).toEqual(first);
    expect(read).toHaveBeenCalledOnce();
  });

  it('reports an unknown user', async () => {
    const unknown = '0d6f6a26-7c66-4b73-9c3b-6d1f0a8f3a11';

    await expect(query.getUser(unknown)).rejects.toMatchObject({ code: 'USER_NOT_FOUND', httpStatus: 404 });
  });

  it('searches by username', async () => {
    await registration.registerUser(ada);
    await registration.registerUser(grace);

    const found = await query.searchUsers(UserSearchInputDto.from({ username: 'grace' }));

    expect(found.users.map((user) => user.username)).toEqual(['grace']);
  });

  it('limits a search', async () => {
    await registration.registerUser(ada);
    await registration.registerUser(grace);

    const found = await query.searchUsers(UserSearchInputDto.from({ limit: 1 }));

    expect(found.users).toHaveLength(1);
  });
});
