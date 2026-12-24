import 'reflect-metadata';
import { Injectable } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  BaseConfig,
  ConfigModule,
  DatabaseDeadlockError,
  SQLiteTransactional,
  TransactionRunner,
  getTransactionRunnerToken,
} from '@archinest/core';
import { TypeOrmService } from '@archinest/postgres-typeorm';
import { Column, Entity } from 'typeorm';
import { afterEach, describe, expect, it } from 'vitest';
import { SQLiteBaseEntity, TypeOrmAdapter } from './index.js';
import { SQLiteModule } from './sqlite.module.js';

@Entity('notes')
class Note extends SQLiteBaseEntity {
  @Column({ type: 'varchar' })
  title!: string;
}

function note(title: string): Note {
  return Object.assign(new Note(), { title });
}

class AppConfig extends BaseConfig {}

function isolated(env: Record<string, string> = {}): AppConfig {
  return AppConfig.load({ env: { SQLITE__SYNCHRONIZE: 'true', ...env } });
}

async function boot(module: DynamicModule | typeof SQLiteModule, extra: (DynamicModule | Promise<DynamicModule>)[] = []) {
  const moduleRef = await Test.createTestingModule({ imports: [...extra, module] }).compile();
  return moduleRef.init();
}

function gate() {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { open, opened };
}

describe('SQLiteModule with the global config', () => {
  afterEach(() => BaseConfig.clearGlobal());

  it('connects from a plain import', async () => {
    BaseConfig.setGlobal(isolated({ SQLITE__COUNT_THRESHOLD: '5' }));

    const app = await boot(SQLiteModule);

    expect(app.get(TypeOrmService).dataSource.options).toMatchObject({ database: ':memory:' });
    expect(app.get(TypeOrmService).settings.countThreshold).toBe(5);
    expect(app.get(getTransactionRunnerToken('sqlite'))).toBe(app.get(TransactionRunner));
    await app.close();
  });

  it('reads the config registered by ConfigModule and supports forRootAsync', async () => {
    const config = ConfigModule.forRoot(isolated({ SQLITE__COUNT_THRESHOLD: '9' }));

    const app = await boot(SQLiteModule.forRootAsync({ useFactory: () => ({ entities: [Note] }) }), [config]);

    expect(app.get(TypeOrmService).settings.countThreshold).toBe(9);
    await app.close();
  });

  it('fails with a clear error without a global config', async () => {
    await expect(boot(SQLiteModule)).rejects.toThrow(/BaseConfig.setGlobal/);
  });
});

describe('SQLite transactions', () => {
  @Injectable()
  class Notes {
    constructor(readonly db: TypeOrmAdapter) {}

    @SQLiteTransactional()
    async add(title: string, wait: Promise<void> = Promise.resolve(), fail = false): Promise<void> {
      await this.db.create(note(title));
      await wait;
      if (fail) throw new Error(title);
    }

    @SQLiteTransactional({ propagation: 'requires-new' })
    async addSeparately(title: string): Promise<void> {
      await this.db.create(note(title));
    }

    @SQLiteTransactional()
    async addThenFail(): Promise<void> {
      await this.addSeparately('inner');
      throw new Error('outer');
    }

    @SQLiteTransactional()
    async addBoth(first: string, second: string): Promise<number> {
      await this.add(first);
      await this.db.dataSource.getRepository(Note).save(note(second));
      return this.db.dataSource.getRepository(Note).count();
    }
  }

  async function notes(timeout?: number) {
    const config = isolated(timeout === undefined ? {} : { SQLITE__TIMEOUT: String(timeout) }).SQLITE;
    const moduleRef = await Test.createTestingModule({
      imports: [SQLiteModule.forRoot({ config, entities: [Note] })],
      providers: [Notes],
    }).compile();
    const app = await moduleRef.init();
    const titles = async (): Promise<string[]> =>
      (await app.get(TypeOrmAdapter).search(Note)).items.map((item) => item.title).sort();
    return { app, logic: app.get(Notes), titles };
  }

  it('keeps concurrent transactions and outside queries apart', async () => {
    const { app, logic, titles } = await notes();
    const slow = gate();

    const failing = logic.add('failing', slow.opened, true);
    const succeeding = logic.add('succeeding');
    const outside = logic.db.create(note('outside'));
    slow.open();

    await expect(failing).rejects.toThrow('failing');
    await succeeding;
    await outside;
    expect(await titles()).toEqual(['outside', 'succeeding']);
    await app.close();
  });

  it('does not block nested calls or repository calls inside a transaction', async () => {
    const { app, logic, titles } = await notes();

    await expect(logic.addBoth('first', 'second')).resolves.toBe(2);
    expect(await titles()).toEqual(['first', 'second']);
    await app.close();
  });

  it('runs requires-new in a savepoint of the open transaction without blocking', async () => {
    const { app, logic, titles } = await notes();

    await expect(logic.addThenFail()).rejects.toThrow('outer');
    expect(await titles()).toEqual([]);
    await app.close();
  });

  it('gives up after TIMEOUT when the database stays locked', async () => {
    const { app, logic, titles } = await notes(0.05);
    const slow = gate();

    const holder = logic.add('holder', slow.opened);
    await expect(logic.add('waiter')).rejects.toBeInstanceOf(DatabaseDeadlockError);
    slow.open();

    await holder;
    expect(await titles()).toEqual(['holder']);
    await app.close();
  });
});
