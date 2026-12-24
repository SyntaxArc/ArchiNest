import type { TransactionOptions } from './transaction-runner.js';
import { Transactional } from './transactional.decorator.js';

export function PostgresTransactional(options?: TransactionOptions): MethodDecorator {
  return Transactional('postgres', options);
}

export function MySQLTransactional(options?: TransactionOptions): MethodDecorator {
  return Transactional('mysql', options);
}

export function SQLiteTransactional(options?: TransactionOptions): MethodDecorator {
  return Transactional('sqlite', options);
}

export function StarRocksTransactional(options?: Omit<TransactionOptions, 'savepoint'>): MethodDecorator {
  return Transactional('starrocks', options);
}
