import { Inject, Injectable } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { BaseConfig, ConfigModule, TransactionRunner, MySQLTransactional, getTransactionRunnerToken } from '@archinest/core';
import { TypeOrmAdapter, TypeOrmService, getTypeOrmServiceToken } from '@archinest/postgres-typeorm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MySQLModule } from './mysql.module.js';

vi.mock('typeorm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('typeorm')>();
  class OfflineDataSource extends actual.DataSource {
    override initialize(): Promise<this> {
      return Promise.resolve(this);
    }
  }
  return { ...actual, DataSource: OfflineDataSource };
});

@Injectable()
class Logic {
  constructor(
    readonly service: TypeOrmService,
    @Inject(getTransactionRunnerToken('mysql')) readonly named: TransactionRunner,
    readonly runner: TransactionRunner,
  ) {}

  @MySQLTransactional()
  create(): void {}
}

class AppConfig extends BaseConfig {}

function isolated(env: Record<string, string> = {}): AppConfig {
  return AppConfig.load({ env: { MYSQL__HOST: 'db.test', MYSQL__COUNT_THRESHOLD: '5', ...env } });
}

async function boot(module: DynamicModule | typeof MySQLModule, extra: (DynamicModule | Promise<DynamicModule>)[] = []) {
  const moduleRef = await Test.createTestingModule({ imports: [...extra, module], providers: [Logic] }).compile();
  return moduleRef.init();
}

describe('MySQLModule with the global config', () => {
  afterEach(() => BaseConfig.clearGlobal());

  it('connects from a plain import', async () => {
    BaseConfig.setGlobal(isolated());

    const app = await boot(MySQLModule);

    expect(app.get(TypeOrmService).dataSource.options).toMatchObject({ host: 'db.test' });
    expect(app.get(TypeOrmService).settings.countThreshold).toBe(5);
    expect(app.get(getTransactionRunnerToken('mysql'))).toBe(app.get(TransactionRunner));
    expect(app.get(TypeOrmAdapter)).toBeDefined();
  });

  it('reads the config registered by ConfigModule', async () => {
    const app = await boot(MySQLModule, [ConfigModule.forRoot(isolated({ MYSQL__COUNT_THRESHOLD: '9' }))]);

    expect(app.get(TypeOrmService).settings.countThreshold).toBe(9);
  });

  it('prefers the config option and supports a second named database', async () => {
    const config = isolated().MYSQL;

    const moduleRef = await Test.createTestingModule({
      imports: [
        MySQLModule.forRoot({ config, countThreshold: 1 }),
        MySQLModule.forRootAsync({ name: 'reports', useFactory: () => ({ config }) }),
      ],
    }).compile();

    expect(moduleRef.get(TypeOrmService).settings.countThreshold).toBe(1);
    expect(moduleRef.get(getTypeOrmServiceToken('reports'))).not.toBe(moduleRef.get(TypeOrmService));
    expect(moduleRef.get(getTransactionRunnerToken('reports'))).not.toBe(moduleRef.get(TransactionRunner));
  });

  it('fails with a clear error without a global config', async () => {
    await expect(boot(MySQLModule)).rejects.toThrow(/BaseConfig.setGlobal/);
  });

  it('replaces the database with the in-memory store, also under a name', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [MySQLModule.forTesting(), MySQLModule.forTesting('reports')],
    }).compile();

    expect(moduleRef.get(getTransactionRunnerToken('mysql'))).toBe(moduleRef.get(TransactionRunner));
    expect(moduleRef.get(getTransactionRunnerToken('reports'))).not.toBe(moduleRef.get(TransactionRunner));
  });
});
