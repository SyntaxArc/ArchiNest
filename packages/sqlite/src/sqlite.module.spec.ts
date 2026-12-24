import 'reflect-metadata';
import {
  TransactionRunner,
  DatabaseConstraintError,
  DatabaseIntegrityError,
  FilterOperationType,
} from '@archinest/core';
import { Test } from '@nestjs/testing';
import { Column, Entity } from 'typeorm';
import { describe, expect, it } from 'vitest';
import { SQLiteBaseEntity, TypeOrmAdapter } from './index.js';
import { SQLiteModule } from './sqlite.module.js';

@Entity('widgets')
class Widget extends SQLiteBaseEntity {
  @Column({ type: 'varchar', unique: true })
  name!: string;
}

function widget(name: string): Widget {
  return Object.assign(new Widget(), { name });
}

async function boot() {
  const app = await Test.createTestingModule({ imports: [SQLiteModule.forTesting({ entities: [Widget] })] }).compile();
  await app.init();
  return { app, db: app.get(TypeOrmAdapter), runner: app.get(TransactionRunner) };
}

describe('SQLiteModule', () => {
  it('creates, searches and fetches entities through node:sqlite', async () => {
    const { app, db } = await boot();

    const saved = await db.create(widget('Alpha'));
    const found = await db.getByUuid(Widget, saved.uuid);
    const result = await db.search(Widget, {
      filters: [{ field: 'name', operation: FilterOperationType.Contains, value: 'lph' }],
      pagination: { page: 1, pageSize: 5 },
    });

    expect(found?.name).toBe('Alpha');
    expect(found?.createdAt).toBeInstanceOf(Date);
    expect(result.totalCount).toBe(1);
    expect(await db.scalars<string>('SELECT name FROM widgets')).toEqual(['Alpha']);
    await app.close();
  });

  it('maps constraint failures to the domain errors', async () => {
    const { app, db } = await boot();
    await db.create(widget('dup'));

    await expect(db.create(widget('dup'))).rejects.toBeInstanceOf(DatabaseConstraintError);
    await expect(db.execute('INSERT INTO widgets (uuid) VALUES (?)', ['x'])).rejects.toBeInstanceOf(DatabaseIntegrityError);
    await app.close();
  });

  it('rolls back a unit of work', async () => {
    const { app, db, runner } = await boot();

    await expect(
      runner.run(async () => {
        await db.create(widget('gone'));
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    expect((await db.search(Widget)).totalCount).toBe(0);
    await app.close();
  });
});
