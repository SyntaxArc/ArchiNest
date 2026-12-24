import { createHash } from 'node:crypto';
import { log } from '@temporalio/activity';
import { ApplicationFailure } from '@temporalio/common';
import {
  BaseError,
  ConnectionTimeoutError,
  DatabaseDeadlockError,
  DatabaseSerializationError,
  DatabaseTimeoutError,
  DeadlineExceededError,
  RateLimitExceededError,
  ResourceExhaustedError,
} from '@archinest/core';
import type { TransactionRunner } from '@archinest/core';
import type { NamedActivity } from '../ports/worker.port.js';
import { stableJson } from './stable-json.js';

const TRANSIENT_ERRORS = [
  ConnectionTimeoutError,
  DatabaseDeadlockError,
  DatabaseSerializationError,
  DatabaseTimeoutError,
  DeadlineExceededError,
  RateLimitExceededError,
  ResourceExhaustedError,
];
const RETRYABLE_STATUSES = new Set([408, 425, 429]);
const claimedNames = new Map<string, unknown>();

export abstract class BaseActivity<T, R, Logic = unknown> implements NamedActivity {
  protected readonly redactRetryableErrors: boolean = false;
  protected readonly method: string = 'execute';

  constructor(private readonly logic?: Logic) {}

  get activityName(): string {
    if (!claimedNames.has(this.method)) claimedNames.set(this.method, this.constructor);
    return claimedNames.get(this.method) === this.constructor ? this.method : `${this.constructor.name}.${this.method}`;
  }

  asActivity(): (input: T) => Promise<R> {
    return (input) => this.execute(input);
  }

  async execute(input: T): Promise<R> {
    try {
      await this.beforeExecute(input);
      const cacheKey = this.isCacheable() ? this.getCacheKey(input) : undefined;
      if (cacheKey !== undefined) {
        const cached = await this.getFromCache(cacheKey);
        if (cached !== undefined && cached !== null) return cached;
      }
      const result = await this.doExecute(input);
      if (cacheKey !== undefined && result !== undefined && result !== null) await this.storeInCache(cacheKey, result, 3600);
      await this.afterExecute(input, result);
      return result;
    } catch (error) {
      await this.handleError(input, error);
      throw this.toFailure(error);
    }
  }

  protected getLogic(): Logic {
    if (this.logic !== undefined) return this.logic;
    throw new Error('Activity must provide a logic instance via constructor or override getLogic()');
  }

  protected abstract doExecute(input: T): Promise<R>;

  protected beforeExecute(input: T): Promise<void> | void {
    this.logActivityEvent('execution_started', { inputType: typeof input });
  }

  protected afterExecute(input: T, result: R): Promise<void> | void {
    this.logActivityEvent('execution_completed', { inputType: typeof input, resultType: typeof result });
  }

  protected handleError(input: T, error: unknown): Promise<void> | void {
    this.logActivityEvent('execution_failed', { inputType: typeof input, errorType: errorName(error) });
  }

  protected isNonRetryable(error: unknown): boolean {
    if (!(error instanceof BaseError) || TRANSIENT_ERRORS.some((type) => error instanceof type)) return false;
    if (RETRYABLE_STATUSES.has(error.httpStatus)) return false;
    return error.httpStatus >= 400 && error.httpStatus < 500;
  }

  protected isCacheable(): boolean {
    return false;
  }

  protected getCacheKey(input: T): string {
    return `${this.constructor.name}:${createHash('sha256').update(stableJson(input)).digest('hex')}`;
  }

  protected getFromCache(_key: string): Promise<R | undefined> | R | undefined {
    return undefined;
  }

  protected storeInCache(_key: string, _result: R, _ttlSeconds: number): Promise<void> | void {
    return undefined;
  }

  protected logActivityEvent(event: string, details: Record<string, unknown> = {}): void {
    log.info('Activity event', { activityClass: this.constructor.name, event, ...details });
  }

  private toFailure(error: unknown): unknown {
    const nonRetryable = this.isNonRetryable(error);
    if (!nonRetryable && !this.redactRetryableErrors) return error;
    const name = errorName(error);
    return ApplicationFailure.create({ message: name, type: error instanceof BaseError ? error.code : name, nonRetryable });
  }
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

export abstract class LogicIntegratedActivity<T, R, Logic = unknown> extends BaseActivity<T, R, Logic> {
  protected executeWithLogic<Result = unknown>(operation: keyof Logic & string, ...args: unknown[]): Promise<Result> {
    const logic = this.getLogic();
    const method = logic[operation] as (...values: unknown[]) => Promise<Result>;
    return method.apply(logic, args);
  }
}

export abstract class TransactionalActivity<T, R, Logic = unknown> extends LogicIntegratedActivity<T, R, Logic> {
  protected override readonly method: string = 'execute_atomic';

  constructor(
    private transaction: TransactionRunner,
    logic?: Logic,
  ) {
    super(logic);
  }

  override asActivity(): (input: T) => Promise<R> {
    return (input) => this.executeInTransaction(input);
  }

  executeInTransaction(input: T): Promise<R> {
    return this.transaction.run(() => this.execute(input));
  }

  runInTransaction<Result>(operation: () => Promise<Result>): Promise<Result> {
    return this.transaction.run(operation);
  }

  withTransactionRunner(runner: TransactionRunner): this {
    const copy = Object.assign(Object.create(Object.getPrototypeOf(this) as object), this) as this;
    copy.transaction = runner;
    return copy;
  }
}
