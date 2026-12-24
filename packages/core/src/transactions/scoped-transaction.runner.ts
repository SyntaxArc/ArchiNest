import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseTransactionError } from '../models/errors/index.js';
import { TransactionRunner } from './transaction-runner.js';
import type { IsolationLevel, TransactionOptions, TransactionPropagation } from './transaction-runner.js';

export interface TransactionRequest {
  readonly propagation: TransactionPropagation;
  readonly opensTransaction: boolean;
  readonly isolationLevel?: IsolationLevel;
}

interface TransactionScope {
  readonly isolationLevel: IsolationLevel | undefined;
  failure?: { readonly error: unknown };
}

const ISOLATION_LEVELS: ReadonlySet<string> = new Set<IsolationLevel>([
  'READ UNCOMMITTED',
  'READ COMMITTED',
  'REPEATABLE READ',
  'SERIALIZABLE',
]);

export function normalizeIsolationLevel(value: string | undefined): IsolationLevel | undefined {
  const level = value?.toUpperCase().replaceAll(/[_-]/g, ' ').trim();
  return level !== undefined && ISOLATION_LEVELS.has(level) ? (level as IsolationLevel) : undefined;
}

const JOINING: ReadonlySet<TransactionPropagation> = new Set(['required', 'mandatory', 'supports']);
const OPENING: ReadonlySet<TransactionPropagation> = new Set(['required', 'requires-new', 'nested']);

function propagationOf(options: TransactionOptions): TransactionPropagation {
  const propagation = options.propagation ?? 'required';
  return options.savepoint === true && propagation === 'required' ? 'nested' : propagation;
}

export abstract class ScopedTransactionRunner extends TransactionRunner {
  private readonly scopes = new AsyncLocalStorage<TransactionScope | undefined>();

  run<T>(work: () => Promise<T>, options: TransactionOptions = {}): Promise<T> {
    const propagation = propagationOf(options);
    const active = this.isActive();
    if (OPENING.has(propagation) && (!active || propagation === 'requires-new')) {
      return this.open(work, propagation, options.isolationLevel);
    }
    if (active && (JOINING.has(propagation) || propagation === 'nested')) {
      return this.enter(work, propagation, options.isolationLevel);
    }
    return this.translating(() =>
      this.execute(() => this.scopes.exit(work), { propagation, opensTransaction: false }),
    );
  }

  protected get defaultIsolationLevel(): IsolationLevel | undefined {
    return undefined;
  }

  protected isActive(): boolean {
    return this.scopes.getStore() !== undefined;
  }

  protected translate(error: unknown): unknown {
    return error;
  }

  protected abstract execute<T>(work: () => Promise<T>, request: TransactionRequest): Promise<T>;

  private open<T>(
    work: () => Promise<T>,
    propagation: TransactionPropagation,
    isolationLevel: IsolationLevel | undefined,
  ): Promise<T> {
    const scope: TransactionScope = { isolationLevel: isolationLevel ?? this.defaultIsolationLevel };
    const scoped = (): Promise<T> =>
      this.scopes.run(scope, async () => {
        const result = await work();
        if (scope.failure !== undefined) throw scope.failure.error;
        return result;
      });
    const request = { propagation, opensTransaction: true, ...(isolationLevel === undefined ? {} : { isolationLevel }) };
    return this.translating(() => this.execute(scoped, request));
  }

  private enter<T>(
    work: () => Promise<T>,
    propagation: TransactionPropagation,
    isolationLevel: IsolationLevel | undefined,
  ): Promise<T> {
    const scope = this.scopes.getStore();
    const attempt = async (): Promise<T> => {
      this.assertSameIsolationLevel(scope, isolationLevel);
      return this.execute(work, { propagation, opensTransaction: false });
    };
    return this.translating(attempt, (error) => {
      if (scope !== undefined && propagation !== 'nested') scope.failure ??= { error };
    });
  }

  private assertSameIsolationLevel(scope: TransactionScope | undefined, requested: IsolationLevel | undefined): void {
    if (scope === undefined || requested === undefined || requested === scope.isolationLevel) return;
    throw new DatabaseTransactionError(
      { reason: 'isolation_level_mismatch', requested, active: scope.isolationLevel ?? 'database default' },
      { message: `The isolation level of an open transaction cannot be changed to ${requested}` },
    );
  }

  private async translating<T>(action: () => Promise<T>, onFailure?: (error: unknown) => void): Promise<T> {
    try {
      return await action();
    } catch (error) {
      const translated = this.translate(error);
      onFailure?.(translated);
      throw translated;
    }
  }
}
