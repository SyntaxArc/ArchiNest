export type TransactionPropagation =
  | 'required'
  | 'requires-new'
  | 'not-supported'
  | 'mandatory'
  | 'never'
  | 'supports'
  | 'nested';

export type IsolationLevel = 'READ UNCOMMITTED' | 'READ COMMITTED' | 'REPEATABLE READ' | 'SERIALIZABLE';

export type DatabaseType = 'postgres' | 'mysql' | 'sqlite' | 'starrocks';

export interface TransactionOptions {
  propagation?: TransactionPropagation;
  savepoint?: boolean;
  isolationLevel?: IsolationLevel;
}

export abstract class TransactionRunner {
  abstract run<T>(work: () => Promise<T>, options?: TransactionOptions): Promise<T>;
}

export const DEFAULT_DATABASE_NAME = 'default';

const DATABASE_MODULES: ReadonlyMap<string, string> = new Map<DatabaseType, string>([
  ['postgres', 'PostgresModule or TypeOrmModule'],
  ['mysql', 'MySQLModule'],
  ['sqlite', 'SQLiteModule'],
  ['starrocks', 'StarRocksModule'],
]);

export function isDefaultDatabase(name: string | undefined): boolean {
  return name === undefined || name === DEFAULT_DATABASE_NAME;
}

export function runnerModuleHint(name?: string): string {
  if (name === undefined) return 'PostgresModule, TypeOrmModule, MySQLModule, SQLiteModule or StarRocksModule';
  return DATABASE_MODULES.get(name) ?? `the module of your database with name "${name}"`;
}

export function getTransactionRunnerToken(name?: string): typeof TransactionRunner | string {
  if (isDefaultDatabase(name)) return TransactionRunner;
  const module = DATABASE_MODULES.get(name as string);
  const token = `ArchiNestTransactionRunner:${name}`;
  return module === undefined ? token : `${token} (import ${module})`;
}
