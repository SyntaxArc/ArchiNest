import { Injectable } from '@nestjs/common';
import { ScopedTransactionRunner } from '@archinest/core';
import type { IsolationLevel, TransactionPropagation, TransactionRequest } from '@archinest/core';
import { Propagation, TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { ClsService } from 'nestjs-cls';
import { isPrismaError, mapPrismaError } from './prisma-error.mapper.js';

const PROPAGATION: Record<TransactionPropagation, Propagation> = {
  required: Propagation.Required,
  'requires-new': Propagation.RequiresNew,
  'not-supported': Propagation.NotSupported,
  mandatory: Propagation.Mandatory,
  never: Propagation.Never,
  supports: Propagation.Supports,
  nested: Propagation.Nested,
};

const PRISMA_LEVELS = {
  'READ UNCOMMITTED': 'ReadUncommitted',
  'READ COMMITTED': 'ReadCommitted',
  'REPEATABLE READ': 'RepeatableRead',
  SERIALIZABLE: 'Serializable',
} as const satisfies Record<IsolationLevel, string>;

@Injectable()
export class PostgresTransactionRunner extends ScopedTransactionRunner {
  constructor(
    private readonly transactionHost: TransactionHost<TransactionalAdapterPrisma>,
    private readonly cls: ClsService,
    private readonly isolationLevel?: IsolationLevel,
  ) {
    super();
  }

  protected override get defaultIsolationLevel(): IsolationLevel | undefined {
    return this.isolationLevel;
  }

  protected override isActive(): boolean {
    return this.transactionHost.isTransactionActive();
  }

  protected override translate(error: unknown): unknown {
    return isPrismaError(error) ? mapPrismaError(error) : error;
  }

  protected override async execute<T>(work: () => Promise<T>, request: TransactionRequest): Promise<T> {
    const propagation = PROPAGATION[request.propagation];
    const level = request.opensTransaction ? (request.isolationLevel ?? this.isolationLevel) : undefined;
    const transaction = (): Promise<T> =>
      level === undefined
        ? this.transactionHost.withTransaction(propagation, work)
        : this.transactionHost.withTransaction(propagation, { isolationLevel: PRISMA_LEVELS[level] }, work);
    return this.cls.isActive() ? transaction() : this.cls.run(transaction);
  }
}
