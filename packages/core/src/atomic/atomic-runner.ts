export type AtomicPropagation =
  | 'required'
  | 'requires-new'
  | 'not-supported'
  | 'mandatory'
  | 'never'
  | 'supports'
  | 'nested';

export interface AtomicOptions {
  propagation?: AtomicPropagation;
}

export abstract class AtomicRunner {
  abstract run<T>(work: () => Promise<T>, options?: AtomicOptions): Promise<T>;
}

export const DEFAULT_DATABASE_NAME = 'default';

export function isDefaultDatabase(name: string | undefined): boolean {
  return name === undefined || name === DEFAULT_DATABASE_NAME;
}

export function getAtomicRunnerToken(name?: string): typeof AtomicRunner | string {
  return isDefaultDatabase(name) ? AtomicRunner : `ArchiNestAtomicRunner:${name}`;
}
