export type TransactionPropagation =
  | 'required'
  | 'requires-new'
  | 'not-supported'
  | 'mandatory'
  | 'never'
  | 'supports'
  | 'nested';

export interface TransactionOptions {
  propagation?: TransactionPropagation;
}

export abstract class TransactionRunner {
  abstract run<T>(work: () => Promise<T>, options?: TransactionOptions): Promise<T>;
}

export const DEFAULT_DATABASE_NAME = 'default';

export function isDefaultDatabase(name: string | undefined): boolean {
  return name === undefined || name === DEFAULT_DATABASE_NAME;
}

export function getTransactionRunnerToken(name?: string): typeof TransactionRunner | string {
  return isDefaultDatabase(name) ? TransactionRunner : `ArchiNestTransactionRunner:${name}`;
}
