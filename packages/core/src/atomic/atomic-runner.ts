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
