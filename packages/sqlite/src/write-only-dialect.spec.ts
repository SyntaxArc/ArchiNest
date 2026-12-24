import 'reflect-metadata';
import { TransactionRunner, InvalidArgumentError, SQLiteConfigSection } from '@archinest/core';
import { TypeOrmModule } from '@archinest/postgres-typeorm';
import { Test } from '@nestjs/testing';
import { Column, Entity } from 'typeorm';
import type { Logger } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildSQLiteDataSourceOptions } from './data-source/sqlite.options.js';
import { SQLiteUpdatableEntity, TypeOrmAdapter } from './index.js';

@Entity('things')
class Thing extends SQLiteUpdatableEntity {
  @Column({ type: 'varchar' })
  name!: string;
}

const queries: string[] = [];
const logger: Logger = {
  logQuery: (query) => queries.push(query),
  logQueryError: () => undefined,
  logQuerySlow: () => undefined,
  logSchemaBuild: () => undefined,
  logMigration: () => undefined,
  log: () => undefined,
};

function thing(name: string): Thing {
  return Object.assign(new Thing(), { name });
}

describe('the StarRocks write path, run on SQLite', () => {
  let db: TypeOrmAdapter;
  let runner: TransactionRunner;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const config = Object.assign(new SQLiteConfigSection(), { SYNCHRONIZE: true });
    const dataSource = buildSQLiteDataSourceOptions({ config, entities: [Thing], overrides: { logger, logging: ['query'] } });
    const app = await Test.createTestingModule({
      imports: [TypeOrmModule.forRoot({ dataSource, dialect: 'starrocks' })],
    }).compile();
    await app.init();
    db = app.get(TypeOrmAdapter);
    runner = app.get(TransactionRunner);
    close = () => app.close();
  });

  afterAll(() => close());

  it('never reads a written row back', async () => {
    queries.length = 0;
    const one = await db.create(thing('one'));
    const many = await db.bulkCreate([thing('two'), thing('three')]);

    expect(queries.filter((query) => query.startsWith('SELECT'))).toEqual([]);
    expect(one.createdAt).toBeInstanceOf(Date);
    for (const row of [one, ...many]) expect((await db.getByUuid(Thing, row.uuid))?.name).toBe(row.name);
  });

  it('updates without selecting after the write', async () => {
    const saved = await db.create(thing('before'));
    queries.length = 0;

    const updated = await db.update(Thing, saved.uuid, { name: 'after' });

    expect(updated?.name).toBe('after');
    expect(queries.map((query) => query.split(' ')[0])).toEqual(['SELECT', 'UPDATE']);
    expect((await db.getByUuid(Thing, saved.uuid))?.name).toBe('after');
    expect(await db.update(Thing, '00000000-0000-4000-8000-000000000000', { name: 'x' })).toBeNull();
  });

  it('rejects savepoint propagation', async () => {
    await expect(runner.run(() => Promise.resolve(1), { propagation: 'nested' })).rejects.toBeInstanceOf(InvalidArgumentError);
  });
});
