import { AsyncLocalStorage } from 'node:async_hooks';
import { QueryFailedError } from 'typeorm';
import type { DataSource, EntityManager, QueryRunner, ReplicationMode } from 'typeorm';

type Release = () => void;
type Work = (manager: EntityManager) => Promise<unknown>;

interface SharedDriver {
  queryRunner?: QueryRunner | undefined;
  createQueryRunner(mode: ReplicationMode): QueryRunner;
}

function busy(): Error {
  return new QueryFailedError('BEGIN', [], Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY' }));
}

export class Mutex {
  private tail: Promise<void> = Promise.resolve();

  constructor(private readonly timeoutMs: number) {}

  acquire(): Promise<Release> {
    const previous = this.tail;
    let release: Release = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    this.tail = previous.then(() => held);
    return new Promise<Release>((resolve, reject) => {
      const timer = setTimeout(() => {
        release();
        reject(busy());
      }, this.timeoutMs);
      void previous.then(() => {
        clearTimeout(timer);
        resolve(release);
      });
    });
  }
}

function guard(runner: QueryRunner, mutex: Mutex): QueryRunner {
  const query = runner.query.bind(runner) as (...args: unknown[]) => Promise<unknown>;
  const start = runner.startTransaction.bind(runner);
  const commit = runner.commitTransaction.bind(runner);
  const rollback = runner.rollbackTransaction.bind(runner);
  let release: Release | undefined;
  const unlock = (): void => {
    release?.();
    release = undefined;
  };
  runner.query = (async (...args: unknown[]) => {
    if (release !== undefined) return query(...args);
    const done = await mutex.acquire();
    try {
      return await query(...args);
    } finally {
      done();
    }
  }) as QueryRunner['query'];
  runner.startTransaction = async (isolationLevel) => {
    release ??= await mutex.acquire();
    try {
      await start(isolationLevel);
    } catch (error) {
      if (!runner.isTransactionActive) unlock();
      throw error;
    }
  };
  runner.commitTransaction = async () => {
    await commit();
    if (!runner.isTransactionActive) unlock();
  };
  runner.rollbackTransaction = async () => {
    try {
      await rollback();
      if (!runner.isTransactionActive) unlock();
    } catch (error) {
      unlock();
      throw error;
    }
  };
  return runner;
}

export function serializedDataSource(dataSource: DataSource, timeoutMs: number): DataSource {
  const mutex = new Mutex(timeoutMs);
  const holder = new AsyncLocalStorage<QueryRunner>();
  const driver = dataSource.driver as unknown as SharedDriver;
  const create = driver.createQueryRunner.bind(driver);
  driver.createQueryRunner = (mode) => {
    const current = holder.getStore();
    if (current?.isTransactionActive) return current;
    driver.queryRunner = undefined;
    return guard(create(mode), mutex);
  };
  const { manager } = dataSource;
  const transaction = manager.transaction.bind(manager) as (...args: unknown[]) => Promise<unknown>;
  manager.transaction = ((...args: unknown[]) => {
    const work = args.at(-1) as Work;
    const held: Work = (inner) => holder.run(inner.queryRunner as QueryRunner, () => work(inner));
    return transaction(...args.slice(0, -1), held);
  }) as EntityManager['transaction'];
  return dataSource;
}
