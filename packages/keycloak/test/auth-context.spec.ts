import 'reflect-metadata';
import { ActorType, OwnerType, UnauthenticatedError } from '@archinest/core';
import type { Actor, Owner } from '@archinest/core';
import { Controller, Get } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AuthContextManager,
  getAuthenticatedActor,
  getAuthenticatedActorAndOwner,
  getAuthenticatedOwner,
  KeycloakMock,
  KeycloakModule,
  Public,
} from '../src/index.js';

async function whoAmI(): Promise<{ sub: string | undefined; pair: [Actor, Owner] }> {
  await new Promise((resolve) => setTimeout(resolve, 5));
  return { sub: AuthContextManager.get()?.sub, pair: getAuthenticatedActorAndOwner() };
}

@Controller('context')
class ContextController {
  @Get()
  current(): Promise<{ sub: string | undefined; pair: [Actor, Owner] }> {
    return whoAmI();
  }

  @Public()
  @Get('public')
  open(): { sub: string | null } {
    return { sub: AuthContextManager.get()?.sub ?? null };
  }
}

describe('authentication context', () => {
  const mock = new KeycloakMock();
  let app: INestApplication;
  let url: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [KeycloakModule.forTesting({ mock, registerGuards: true })],
      controllers: [ContextController],
    }).compile();
    app = module.createNestApplication();
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  });
  afterAll(async () => {
    await app.close();
  });

  const call = async (path: string, sub: string): Promise<unknown> =>
    (await fetch(`${url}${path}`, { headers: { authorization: `Bearer ${await mock.issueToken({ sub })}` } })).json();

  it('gives each request its own caller', async () => {
    const subjects = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'];

    const replies = await Promise.all(subjects.map((sub) => call('/context', sub)));

    replies.forEach((reply, index) => {
      const sub = subjects[index] as string;
      expect(reply).toMatchObject({ sub, pair: [{ id: sub, type: ActorType.User }, { type: OwnerType.User }] });
    });
  });

  it('is empty on a public route and outside a request', async () => {
    expect(await call('/context/public', '00000000-0000-4000-8000-000000000001')).toEqual({ sub: null });
    expect(AuthContextManager.get()).toBeUndefined();
    expect(() => getAuthenticatedOwner()).toThrow(UnauthenticatedError);
    expect(() => getAuthenticatedActor()).toThrow(UnauthenticatedError);
  });
});
