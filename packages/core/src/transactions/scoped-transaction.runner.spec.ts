import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { Injectable } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { DatabaseTransactionError } from '../models/errors/index.js';
import { PostgresTransactional, StarRocksTransactional } from './database-transactional.decorators.js';
import { ScopedTransactionRunner, normalizeIsolationLevel } from './scoped-transaction.runner.js';
import type { TransactionRequest } from './scoped-transaction.runner.js';
import { getTransactionRunnerToken } from './transaction-runner.js';

class RecordingRunner extends ScopedTransactionRunner {
  readonly events: string[] = [];
  readonly requests: TransactionRequest[] = [];

  protected override get defaultIsolationLevel() {
    return 'REPEATABLE READ' as const;
  }

  protected override async execute<T>(work: () => Promise<T>, request: TransactionRequest): Promise<T> {
    this.requests.push(request);
    const boundary = request.opensTransaction ? 'transaction' : request.propagation === 'nested' ? 'savepoint' : undefined;
    if (boundary === undefined) return work();
    try {
      const result = await work();
      this.events.push(`commit ${boundary}`);
      return result;
    } catch (error) {
      this.events.push(`rollback ${boundary}`);
      throw error;
    }
  }
}

const failure = new Error('first');

function fail(error: Error = failure): () => Promise<never> {
  return () => Promise.reject(error);
}

async function swallow(work: Promise<unknown>): Promise<void> {
  await work.catch(() => undefined);
}

describe('ScopedTransactionRunner', () => {
  it('rolls back and rethrows the first nested error even when it was caught', async () => {
    const runner = new RecordingRunner();

    const outcome = runner.run(async () => {
      await swallow(runner.run(fail()));
      await swallow(runner.run(fail(new Error('second'))));
      return 'done';
    });

    await expect(outcome).rejects.toBe(failure);
    expect(runner.events).toEqual(['rollback transaction']);
  });

  it('keeps the outer transaction when a savepoint fails', async () => {
    const runner = new RecordingRunner();

    const result = await runner.run(async () => {
      await swallow(runner.run(fail(), { savepoint: true }));
      await swallow(runner.run(fail(), { propagation: 'nested' }));
      return 'done';
    });

    expect(result).toBe('done');
    expect(runner.events).toEqual(['rollback savepoint', 'rollback savepoint', 'commit transaction']);
  });

  it('dooms the transaction when a plain nested call fails inside a savepoint', async () => {
    const runner = new RecordingRunner();

    const outcome = runner.run(async () => {
      await swallow(runner.run(() => runner.run(fail()), { savepoint: true }));
    });

    await expect(outcome).rejects.toBe(failure);
    expect(runner.events).toEqual(['rollback savepoint', 'rollback transaction']);
  });

  it('keeps the failure of an independent transaction to itself', async () => {
    const runner = new RecordingRunner();

    await runner.run(async () => {
      await swallow(runner.run(fail(), { propagation: 'requires-new' }));
    });

    expect(runner.events).toEqual(['rollback transaction', 'commit transaction']);
  });

  it('forgets the failure with the next transaction', async () => {
    const runner = new RecordingRunner();
    await swallow(runner.run(() => swallow(runner.run(fail()))));

    await expect(runner.run(async () => 'next')).resolves.toBe('next');
  });

  it('refuses another isolation level inside an open transaction', async () => {
    const runner = new RecordingRunner();

    const outcome = runner.run(async () => {
      await runner.run(async () => undefined, { isolationLevel: 'REPEATABLE READ' });
      await runner.run(async () => undefined, { isolationLevel: 'SERIALIZABLE' });
    });

    await expect(outcome).rejects.toBeInstanceOf(DatabaseTransactionError);
  });

  it('asks the driver for a level only when the caller gave one', async () => {
    const runner = new RecordingRunner();

    await runner.run(async () => undefined);
    await runner.run(async () => undefined, { isolationLevel: 'SERIALIZABLE' });

    expect(runner.requests).toEqual([
      { propagation: 'required', opensTransaction: true },
      { propagation: 'required', opensTransaction: true, isolationLevel: 'SERIALIZABLE' },
    ]);
  });

  it('reads isolation levels in any spelling', () => {
    expect(normalizeIsolationLevel('repeatable_read')).toBe('REPEATABLE READ');
    expect(normalizeIsolationLevel('')).toBeUndefined();
    expect(normalizeIsolationLevel(undefined)).toBeUndefined();
  });
});

describe('database decorators', () => {
  @Injectable()
  class Repository {
    @PostgresTransactional({ savepoint: true })
    async onPostgres(): Promise<string> {
      return 'postgres';
    }

    @StarRocksTransactional()
    async onStarRocks(): Promise<string> {
      return 'starrocks';
    }
  }

  it('injects the runner registered for the database', async () => {
    const postgres = new RecordingRunner();
    const starrocks = new RecordingRunner();
    const moduleRef = await Test.createTestingModule({
      providers: [
        Repository,
        { provide: getTransactionRunnerToken('postgres'), useValue: postgres },
        { provide: getTransactionRunnerToken('starrocks'), useValue: starrocks },
      ],
    }).compile();

    await moduleRef.get(Repository).onPostgres();

    expect(postgres.events).toEqual(['commit transaction']);
    expect(starrocks.events).toEqual([]);
  });

  it('tells which module to import when the runner is missing', async () => {
    await expect(Test.createTestingModule({ providers: [Repository] }).compile()).rejects.toThrow(
      /import (PostgresModule or TypeOrmModule|StarRocksModule)/,
    );
    expect(() => new Repository().onStarRocks()).toThrow(/import StarRocksModule/);
  });
});
