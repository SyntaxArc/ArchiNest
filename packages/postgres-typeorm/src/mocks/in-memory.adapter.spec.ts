import 'reflect-metadata';
import { Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  Transactional,
  TransactionRunner,
  DatabaseConstraintError,
  DeletableEntity,
  FilterOperationType,
  InvalidArgumentError,
  SortOrderType,
} from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { TypeOrmDeletableEntity } from '../entities/typeorm.entities.js';
import { TypeOrmAdapterPort } from '../ports/typeorm-adapter.port.js';
import { InMemoryTransactionRunner, InMemoryTypeOrmAdapter, InMemoryTypeOrmModule } from './in-memory.adapter.js';

class Member extends TypeOrmDeletableEntity {
  email!: string;
  rank!: number;
}

function member(email: string, rank = 0): Member {
  return Object.assign(new Member(), { email, rank });
}

describe('InMemoryTypeOrmAdapter', () => {
  it('implements the port', () => {
    expect(new InMemoryTypeOrmAdapter()).toBeInstanceOf(TypeOrmAdapterPort);
  });

  it('fills identity and timestamps like the database would', async () => {
    const adapter = new InMemoryTypeOrmAdapter();

    const created = await adapter.create(member('a@x.io'));

    expect(created.uuid).toMatch(/^[0-9a-f-]{36}$/);
    expect(created.createdAt).toBeInstanceOf(Date);
    expect(created.updatedAt).toBeInstanceOf(Date);
    expect(created.deletedAt).toBeNull();
    expect(created).toBeInstanceOf(DeletableEntity);
  });

  it('creates from the entity class and its values', async () => {
    const adapter = new InMemoryTypeOrmAdapter();

    const created = await adapter.create(Member, { email: 'a@x.io', rank: 2 });
    const many = await adapter.bulkCreate(Member, [{ email: 'b@x.io' }, { email: 'c@x.io' }]);

    expect(created).toBeInstanceOf(Member);
    expect(created.uuid).toMatch(/^[0-9a-f-]{36}$/);
    expect((await adapter.getByUuid(Member, created.uuid))?.rank).toBe(2);
    expect(many.map((row) => row.email)).toEqual(['b@x.io', 'c@x.io']);
    expect((await adapter.search(Member)).totalCount).toBe(3);
  });

  it('returns copies, never the stored object', async () => {
    const adapter = new InMemoryTypeOrmAdapter();
    const created = await adapter.create(member('a@x.io'));

    created.email = 'changed';
    const read = await adapter.getByUuid(Member, created.uuid);

    expect(read?.email).toBe('a@x.io');
    expect(read).not.toBe(await adapter.getByUuid(Member, created.uuid));
    expect(read).toBeInstanceOf(Member);
  });

  it('enforces registered unique fields', async () => {
    const adapter = new InMemoryTypeOrmAdapter().registerUnique(Member, ['email']);
    await adapter.create(member('a@x.io'));

    await expect(adapter.create(member('a@x.io'))).rejects.toBeInstanceOf(DatabaseConstraintError);
    await expect(adapter.create(member('b@x.io'))).resolves.toBeDefined();
  });

  it('rejects a duplicate uuid', async () => {
    const adapter = new InMemoryTypeOrmAdapter();
    const first = await adapter.create(member('a@x.io'));

    await expect(adapter.create(Object.assign(member('b@x.io'), { uuid: first.uuid }))).rejects.toBeInstanceOf(
      DatabaseConstraintError,
    );
  });

  it('bulk create is all or nothing', async () => {
    const adapter = new InMemoryTypeOrmAdapter().registerUnique(Member, ['email']);

    await expect(adapter.bulkCreate([member('a@x.io'), member('a@x.io')])).rejects.toBeInstanceOf(DatabaseConstraintError);

    expect((await adapter.search(Member)).totalCount).toBe(0);
  });

  it('updates, protecting managed columns', async () => {
    const adapter = new InMemoryTypeOrmAdapter();
    const created = await adapter.create(member('a@x.io'));

    const updated = await adapter.update(Member, created.uuid, { rank: 4 });

    expect(updated?.rank).toBe(4);
    expect(await adapter.update(Member, 'gone', { rank: 1 })).toBeNull();
    await expect(adapter.update(Member, created.uuid, { uuid: 'x' } as never)).rejects.toBeInstanceOf(InvalidArgumentError);
  });

  it('rejects every immutable field with the same message, even for an unknown row', async () => {
    const adapter = new InMemoryTypeOrmAdapter();
    const created = await adapter.create(member('a@x.io'));

    for (const field of ['uuid', 'createdAt', 'updatedAt', 'deletedAt']) {
      for (const uuid of [created.uuid, 'gone']) {
        const error = await adapter.update(Member, uuid, { [field]: null } as never).catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(InvalidArgumentError);
        expect((error as InvalidArgumentError).message).toBe(`${field} cannot be changed`);
      }
    }
  });

  it('soft deletes, hides, restores and hard deletes', async () => {
    const adapter = new InMemoryTypeOrmAdapter();
    const created = await adapter.create(member('a@x.io'));

    expect(await adapter.softDelete(Member, created.uuid)).toBe(true);
    expect(await adapter.softDelete(Member, created.uuid)).toBe(false);
    expect(await adapter.getByUuid(Member, created.uuid)).toBeNull();
    expect((await adapter.getByUuid(Member, created.uuid, { withDeleted: true }))?.isDeleted).toBe(true);
    expect(await adapter.update(Member, created.uuid, { rank: 1 })).toBeNull();
    expect((await adapter.search(Member)).totalCount).toBe(0);
    expect((await adapter.search(Member, {}, { withDeleted: true })).totalCount).toBe(1);
    expect(await adapter.restore(Member, created.uuid)).toBe(true);
    expect(await adapter.restore(Member, created.uuid)).toBe(false);
    expect(await adapter.delete(Member, created.uuid)).toBe(true);
    expect(await adapter.delete(Member, created.uuid)).toBe(false);
    expect(await adapter.bulkDelete(Member, ['x', 'y'])).toBe(0);
  });

  it('searches with filters, sort and pagination', async () => {
    const adapter = new InMemoryTypeOrmAdapter();
    await adapter.bulkCreate(Array.from({ length: 12 }, (_, index) => member(`m${index}@x.io`, index)));

    const result = await adapter.search(Member, {
      filters: [{ field: 'rank', operation: FilterOperationType.GreaterThanOrEqual, value: 2 }],
      sort: [{ column: 'rank', order: SortOrderType.Descending }],
      pagination: { page: 2, pageSize: 4 },
    });

    expect(result.items.map((row) => row.rank)).toEqual([7, 6, 5, 4]);
    expect(result).toMatchObject({ totalCount: 10, totalCountEstimated: false });
  });

  it('rejects invalid pagination like the real adapter', async () => {
    const adapter = new InMemoryTypeOrmAdapter();

    await expect(adapter.search(Member, { pagination: { page: 0, pageSize: 1 } })).rejects.toBeInstanceOf(
      InvalidArgumentError,
    );
  });

  it('reports health and can be forced down', async () => {
    const adapter = new InMemoryTypeOrmAdapter();

    expect((await adapter.check())['database']?.status).toBe('up');
    adapter.setHealthy(false);
    expect((await adapter.check('db'))['db']).toMatchObject({ status: 'down', code: 'DATABASE_UNAVAILABLE' });
  });

  it('clears everything', async () => {
    const adapter = new InMemoryTypeOrmAdapter();
    await adapter.create(member('a@x.io'));

    adapter.clear();

    expect((await adapter.search(Member)).totalCount).toBe(0);
  });
});

describe('InMemoryTransactionRunner', () => {
  it('rolls the store back when the work fails and keeps it on success', async () => {
    const adapter = new InMemoryTypeOrmAdapter();
    const runner = new InMemoryTransactionRunner(adapter);

    await runner.run(() => adapter.create(member('kept@x.io')));
    await expect(
      runner.run(async () => {
        await adapter.create(member('lost@x.io'));
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    expect((await adapter.search(Member)).items.map((row) => row.email)).toEqual(['kept@x.io']);
  });

  it('lets a nested required call join the outer unit', async () => {
    const adapter = new InMemoryTypeOrmAdapter();
    const runner = new InMemoryTransactionRunner(adapter);

    await expect(
      runner.run(async () => {
        await adapter.create(member('outer@x.io'));
        await runner.run(() => adapter.create(member('inner@x.io')));
        throw new Error('outer failed');
      }),
    ).rejects.toThrow('outer failed');

    expect((await adapter.search(Member)).totalCount).toBe(0);
  });

  it('rolls back only a nested savepoint', async () => {
    const adapter = new InMemoryTypeOrmAdapter();
    const runner = new InMemoryTransactionRunner(adapter);

    await runner.run(async () => {
      await adapter.create(member('kept@x.io'));
      await runner
        .run(
          async () => {
            await adapter.create(member('dropped@x.io'));
            throw new Error('inner failed');
          },
          { propagation: 'nested' },
        )
        .catch(() => undefined);
    });

    expect((await adapter.search(Member)).items.map((row) => row.email)).toEqual(['kept@x.io']);
  });

  it('enforces mandatory and never propagation', async () => {
    const runner = new InMemoryTransactionRunner(new InMemoryTypeOrmAdapter());

    await expect(runner.run(async () => 1, { propagation: 'mandatory' })).rejects.toThrow(/mandatory/);
    await expect(runner.run(() => runner.run(async () => 1, { propagation: 'never' }))).rejects.toThrow(/never/);
    expect(await runner.run(async () => 2, { propagation: 'never' })).toBe(2);
    expect(await runner.run(async () => 3, { propagation: 'supports' })).toBe(3);
    expect(await runner.run(async () => 4, { propagation: 'not-supported' })).toBe(4);
    expect(await runner.run(() => runner.run(async () => 5, { propagation: 'mandatory' }))).toBe(5);
  });
});

describe('InMemoryTypeOrmModule', () => {
  @Injectable()
  class MemberLogic {
    constructor(private readonly db: TypeOrmAdapterPort) {}

    @Transactional()
    async addBoth(fail: boolean): Promise<void> {
      await this.db.create(member('one@x.io'));
      await this.db.create(member('two@x.io'));
      if (fail) throw new Error('boom');
    }

    count(): Promise<number> {
      return this.db.search(Member).then((result) => result.totalCount);
    }
  }

  it('lets a logic run @Transactional() against the in-memory store', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [InMemoryTypeOrmModule.forRoot()],
      providers: [MemberLogic],
    }).compile();
    const logic = moduleRef.get(MemberLogic);

    await logic.addBoth(false);
    expect(await logic.count()).toBe(2);
    moduleRef.get(InMemoryTypeOrmAdapter).clear();
    await expect(logic.addBoth(true)).rejects.toThrow('boom');
    expect(await logic.count()).toBe(0);
    expect(moduleRef.get(TransactionRunner)).toBeInstanceOf(InMemoryTransactionRunner);
    expect(moduleRef.get(TypeOrmAdapterPort)).toBe(moduleRef.get(InMemoryTypeOrmAdapter));
  });
});
