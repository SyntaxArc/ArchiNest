import 'reflect-metadata';
import { DatabaseConstraintError, FilterOperationType, InvalidArgumentError } from '@archinest/core';
import type { TransactionHost } from '@nestjs-cls/transactional';
import { QueryFailedError } from 'typeorm';
import type { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { TypeOrmDeletableEntity } from '../entities/typeorm.entities.js';
import { TypeOrmAdapterPort } from '../ports/typeorm-adapter.port.js';
import { TypeOrmAdapter } from './typeorm.adapter.js';
import { TypeOrmService } from './typeorm.service.js';

class Note extends TypeOrmDeletableEntity {
  title!: string;
}

function duplicate(): QueryFailedError {
  return new QueryFailedError('INSERT', [], Object.assign(new Error('dup'), { code: '23505', constraint: 'u' }));
}

interface Fakes {
  adapter: TypeOrmAdapter;
  repository: Record<string, ReturnType<typeof vi.fn>>;
  manager: Record<string, ReturnType<typeof vi.fn>>;
  dataSource: { createQueryRunner: ReturnType<typeof vi.fn> };
  state: { active: boolean };
}

function build(): Fakes {
  const repository = {
    findOne: vi.fn(),
    findOneBy: vi.fn(),
    merge: vi.fn((current: object, changes: object) => Object.assign(current, changes)),
    save: vi.fn(async (value: unknown) => value),
    delete: vi.fn(async () => ({ affected: 1 })),
    softDelete: vi.fn(async () => ({ affected: 1 })),
    restore: vi.fn(async () => ({ affected: 0 })),
    createQueryBuilder: vi.fn(),
  };
  const manager = {
    insert: vi.fn(async () => undefined),
    query: vi.fn(async () => [{ ok: 1 }]),
    getRepository: vi.fn(() => repository),
  };
  const dataSource = { createQueryRunner: vi.fn(), options: { type: 'postgres' } };
  const state = { active: false };
  const connection = { driver: { isReturningSqlSupported: () => true } };
  const host = { tx: Object.assign(manager, { connection }), isTransactionActive: () => state.active } as unknown as TransactionHost;
  const service = new TypeOrmService(dataSource as unknown as DataSource, { countThreshold: 10 });
  return { adapter: new TypeOrmAdapter(host as never, service), repository, manager, dataSource, state };
}

describe('TypeOrmAdapter', () => {
  it('implements the adapter port', () => {
    expect(build().adapter).toBeInstanceOf(TypeOrmAdapterPort);
  });

  it('exposes the ambient manager, data source and transaction state', () => {
    const { adapter, manager, state, dataSource } = build();

    expect(adapter.manager).toBe(manager);
    expect(adapter.dataSource).toBe(dataSource);
    expect(adapter.isInTransaction).toBe(false);
    state.active = true;
    expect(adapter.isInTransaction).toBe(true);
  });

  it('creates through insert using the entity class', async () => {
    const { adapter, manager } = build();
    const note = Object.assign(new Note(), { title: 't' });

    expect(await adapter.create(note)).toBe(note);
    expect(manager.insert).toHaveBeenCalledWith(Note, note);
  });

  it('creates from the entity class and its values', async () => {
    const { adapter, manager } = build();

    const note = await adapter.create(Note, { title: 't' });

    expect(note).toBeInstanceOf(Note);
    expect(note.title).toBe('t');
    expect(manager.insert).toHaveBeenCalledWith(Note, note);
  });

  it('bulk creates from the entity class and a list of values', async () => {
    const { adapter, manager } = build();

    const notes = await adapter.bulkCreate(Note, [{ title: 'a' }, { title: 'b' }]);

    expect(notes.map((note) => note.title)).toEqual(['a', 'b']);
    expect(notes.every((note) => note instanceof Note)).toBe(true);
    expect(manager.insert).toHaveBeenCalledWith(Note, notes);
    expect(await adapter.bulkCreate(Note, [])).toEqual([]);
    expect(manager.insert).toHaveBeenCalledTimes(1);
  });

  it('bulk creates in one insert and skips an empty list', async () => {
    const { adapter, manager } = build();
    const notes = [new Note(), new Note()];

    expect(await adapter.bulkCreate(notes)).toEqual(notes);
    expect(manager.insert).toHaveBeenCalledTimes(1);
    expect(await adapter.bulkCreate([])).toEqual([]);
    expect(manager.insert).toHaveBeenCalledTimes(1);
  });

  it('maps driver errors raised by helpers', async () => {
    const { adapter, manager } = build();
    manager.insert?.mockRejectedValueOnce(duplicate());
    manager.query?.mockRejectedValueOnce(duplicate());

    await expect(adapter.create(new Note())).rejects.toBeInstanceOf(DatabaseConstraintError);
    await expect(adapter.execute('SELECT 1')).rejects.toBeInstanceOf(DatabaseConstraintError);
  });

  it('passes parameters to execute', async () => {
    const { adapter, manager } = build();

    expect(await adapter.execute('SELECT $1', [7])).toEqual([{ ok: 1 }]);
    expect(manager.query).toHaveBeenCalledWith('SELECT $1', [7]);
  });

  it('gets by uuid excluding soft-deleted rows unless asked', async () => {
    const { adapter, repository } = build();
    repository.findOne?.mockResolvedValue(null);

    expect(await adapter.getByUuid(Note, 'u1')).toBeNull();
    await adapter.getByUuid(Note, 'u1', { withDeleted: true });

    expect(repository.findOne).toHaveBeenNthCalledWith(1, { where: { uuid: 'u1' }, withDeleted: false });
    expect(repository.findOne).toHaveBeenNthCalledWith(2, { where: { uuid: 'u1' }, withDeleted: true });
  });

  it('updates by loading, merging and saving', async () => {
    const { adapter, repository } = build();
    const current = Object.assign(new Note(), { uuid: 'u1', title: 'old' });
    repository.findOneBy?.mockResolvedValueOnce(current).mockResolvedValueOnce(null);

    const updated = await adapter.update(Note, 'u1', { title: 'new' });

    expect(updated?.title).toBe('new');
    expect(repository.save).toHaveBeenCalledWith(current);
    expect(await adapter.update(Note, 'gone', { title: 'x' })).toBeNull();
  });

  it('rejects changes to immutable fields before querying', async () => {
    const { adapter, repository } = build();

    for (const field of ['uuid', 'createdAt', 'updatedAt', 'deletedAt']) {
      const error = await adapter.update(Note, 'u1', { [field]: 'x' } as never).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(InvalidArgumentError);
      expect((error as InvalidArgumentError).message).toBe(`${field} cannot be changed`);
    }
    expect(repository.findOneBy).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('reports whether deletes, soft deletes and restores affected a row', async () => {
    const { adapter, repository } = build();

    expect(await adapter.delete(Note, 'u1')).toBe(true);
    expect(repository.delete).toHaveBeenCalledWith({ uuid: 'u1' });
    expect(await adapter.softDelete(Note, 'u1')).toBe(true);
    expect(await adapter.restore(Note, 'u1')).toBe(false);
    expect(await adapter.bulkDelete(Note, ['a', 'b'])).toBe(1);
    expect(repository.delete).toHaveBeenLastCalledWith(['a', 'b']);
    expect(await adapter.bulkDelete(Note, [])).toBe(0);
  });

  it('rejects invalid searches as invalid arguments before querying', async () => {
    const { adapter, repository } = build();
    repository.createQueryBuilder?.mockReturnValue({
      expressionMap: { mainAlias: undefined },
      alias: 'e',
    });

    await expect(
      adapter.search(Note, { filters: [{ field: 'title', operation: FilterOperationType.Equal }] }),
    ).rejects.toBeInstanceOf(InvalidArgumentError);
  });

  describe('check', () => {
    function runner(query: () => Promise<unknown>): { query: typeof query; release: ReturnType<typeof vi.fn> } {
      return { query, release: vi.fn(async () => undefined) };
    }

    it('reports up and releases the connection', async () => {
      const { adapter, dataSource } = build();
      const queryRunner = runner(async () => [{ '?column?': 1 }]);
      dataSource.createQueryRunner.mockReturnValue(queryRunner);

      const result = await adapter.check();

      expect(result['database']).toMatchObject({ status: 'up' });
      expect(result['database']?.latencyMs).toBeGreaterThanOrEqual(0);
      expect(queryRunner.release).toHaveBeenCalled();
    });

    it('uses the key it is given', async () => {
      const { adapter, dataSource } = build();
      dataSource.createQueryRunner.mockReturnValue(runner(async () => []));

      expect(Object.keys(await adapter.check('primary'))).toEqual(['primary']);
    });

    it('reports down with a mapped code and no driver details', async () => {
      const { adapter, dataSource } = build();
      const refused = Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:5432 password=secret'), { code: 'ECONNREFUSED' });
      dataSource.createQueryRunner.mockReturnValue(runner(async () => Promise.reject(refused)));

      const result = await adapter.check('db');

      expect(result['db']).toMatchObject({ status: 'down', code: 'DATABASE_UNAVAILABLE', message: 'Database is unreachable' });
      expect(JSON.stringify(result)).not.toContain('secret');
    });

    it('reports down on timeout', async () => {
      const { adapter, dataSource } = build();
      dataSource.createQueryRunner.mockReturnValue(runner(() => new Promise(() => undefined)));

      const result = await adapter.check('db', 20);

      expect(result['db']).toMatchObject({ status: 'down', code: 'DATABASE_TIMEOUT' });
    });

    it('reports a statement timeout from the driver as a timeout', async () => {
      const { adapter, dataSource } = build();
      const canceled = Object.assign(new Error('canceling statement due to statement timeout'), {
        code: '57014',
        severity: 'ERROR',
      });
      dataSource.createQueryRunner.mockReturnValue(runner(async () => Promise.reject(canceled)));

      const result = await adapter.check('db');

      expect(result['db']).toMatchObject({ status: 'down', code: 'DATABASE_TIMEOUT' });
    });

    it('reports down when no connection can be created', async () => {
      const { adapter, dataSource } = build();
      dataSource.createQueryRunner.mockImplementation(() => {
        throw new Error('Driver not connected');
      });

      expect((await adapter.check())['database']).toMatchObject({ status: 'down', code: 'DATABASE_UNAVAILABLE' });
    });
  });
});
