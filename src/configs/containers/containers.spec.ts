import 'reflect-metadata';
import { Global, Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { AtomicRunner } from '@archinest/core';
import { UserLogic } from '@/logics/user/user.logic.js';
import { UserPostgresAdapter } from '@/repositories/user/adapters/user-postgres.adapter.js';
import { UserRepository } from '@/repositories/user/user.repository.js';
import { UserModule } from './user.module.js';

@Injectable()
class IntrudingLogic {
  constructor(readonly repository: UserRepository) {}
}

@Module({ imports: [UserModule], providers: [IntrudingLogic] })
class IntruderModule {}

@Injectable()
class WellBehavedLogic {
  constructor(readonly users: UserLogic) {}
}

@Module({ imports: [UserModule], providers: [WellBehavedLogic] })
class WellBehavedModule {}

@Global()
@Module({
  providers: [{ provide: AtomicRunner, useValue: { run: <T>(work: () => Promise<T>) => work() } }],
  exports: [AtomicRunner],
})
class FakeAtomicModule {}

function compile(imports: unknown[]) {
  return Test.createTestingModule({ imports: [FakeAtomicModule, ...(imports as never[])] })
    .overrideProvider(UserPostgresAdapter)
    .useValue({})
    .compile();
}

describe('UserModule encapsulation', () => {
  it('lets another module inject UserLogic', async () => {
    const moduleRef = await compile([WellBehavedModule]);

    expect(moduleRef.get(WellBehavedLogic).users).toBeInstanceOf(UserLogic);
  });

  it('refuses to let another module inject UserRepository', async () => {
    await expect(compile([IntruderModule])).rejects.toThrow(/dependencies of the IntrudingLogic[\s\S]*UserRepository/);
  });
});
