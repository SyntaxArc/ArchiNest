import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DTO_VALIDATION_DEFAULTS, DomainExceptionFilter } from '@archinest/core';
import { KeycloakMock, KeycloakModule } from '@archinest/keycloak';
import { UserLogic } from '@/logics/user/user.logic.js';
import { CreateUserOutputDto } from '@/models/dtos/user/v1/user-domain.dto.js';
import { UserV1Controller } from './user.controller.js';

const created = CreateUserOutputDto.from({
  uuid: '0d6f6a26-7c66-4b73-9c3b-6d1f0a8f3a11',
  email: 'ada@example.com',
  username: 'ada',
  createdAt: new Date('2026-01-01T00:00:00Z'),
});

const SUBJECT = '7f0c5a52-3b7e-4d8c-9a57-0c1de2a4b942';
const ADMIN = 'a2b6d1f4-55c0-4f3e-8d2a-3c9e7b1f6a01';

const keycloak = new KeycloakMock();
const createUser = vi.fn().mockResolvedValue(created);
const deleteUser = vi.fn().mockResolvedValue(undefined);

let app: INestApplication;

beforeEach(async () => {
  createUser.mockClear();
  deleteUser.mockClear();
  const moduleRef = await Test.createTestingModule({
    imports: [KeycloakModule.forTesting({ mock: keycloak, registerGuards: true })],
    controllers: [UserV1Controller],
    providers: [
      { provide: UserLogic, useValue: { createUser, deleteUser } },
      { provide: APP_PIPE, useFactory: () => new ValidationPipe(DTO_VALIDATION_DEFAULTS) },
      { provide: APP_FILTER, useClass: DomainExceptionFilter },
    ],
  }).compile();
  app = moduleRef.createNestApplication();
  await app.init();
});

afterEach(async () => {
  await app.close();
});

async function bearer(sub: string, realmRoles: string[]): Promise<string> {
  return `Bearer ${await keycloak.issueToken({ sub, realmRoles })}`;
}

describe('UserV1Controller', () => {
  const body = { email: 'ada@example.com', username: 'ada', password: 'correct horse battery' };

  it('feeds the token subject into the domain input as actorId', async () => {
    await request(app.getHttpServer())
      .post('/users')
      .set('authorization', await bearer(SUBJECT, ['user']))
      .send(body)
      .expect(201);

    expect(createUser).toHaveBeenCalledOnce();
    expect(createUser.mock.calls[0]?.[0]).toMatchObject({ actorId: SUBJECT, email: 'ada@example.com' });
  });

  it('ignores an actor id sent in a header or in the body', async () => {
    await request(app.getHttpServer())
      .post('/users')
      .set('authorization', await bearer(SUBJECT, ['user']))
      .set('x-actor-id', 'forged')
      .send({ ...body, actorId: 'forged' })
      .expect(201);

    expect(createUser.mock.calls[0]?.[0]).toMatchObject({ actorId: SUBJECT });
  });

  it('requires the admin role to delete and passes the admin as actorId', async () => {
    const uuid = '6f1b0d2e-3c4a-4b5d-8e9f-0a1b2c3d4e5f';

    await request(app.getHttpServer()).delete(`/users/${uuid}`).set('authorization', await bearer(SUBJECT, ['user'])).expect(403);
    expect(deleteUser).not.toHaveBeenCalled();

    await request(app.getHttpServer()).delete(`/users/${uuid}`).set('authorization', await bearer(ADMIN, ['admin'])).expect(204);
    expect(deleteUser.mock.calls[0]?.[0]).toMatchObject({ actorId: ADMIN, uuid });
  });
});
