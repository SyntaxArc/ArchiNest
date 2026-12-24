import { Injectable } from '@nestjs/common';
import { InvalidArgumentError, ScopedTransactionRunner, normalizeIsolationLevel } from '@archinest/core';
import type { IsolationLevel, TransactionPropagation, TransactionRequest } from '@archinest/core';
import { Propagation, TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { ClsService } from 'nestjs-cls';
import { isDatabaseError, mapTypeOrmError } from './typeorm-error.mapper.js';
import { TypeOrmService } from './typeorm.service.js';

const PROPAGATION: Record<TransactionPropagation, Propagation> = {
  required: Propagation.Required,
  'requires-new': Propagation.RequiresNew,
  'not-supported': Propagation.NotSupported,
  mandatory: Propagation.Mandatory,
  never: Propagation.Never,
  supports: Propagation.Supports,
  nested: Propagation.Nested,
};

@Injectable()
export class TypeOrmTransactionRunner extends ScopedTransactionRunner {
  constructor(
    private readonly transactionHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly cls: ClsService,
    private readonly service?: TypeOrmService,
  ) {
    super();
  }

  protected override get defaultIsolationLevel(): IsolationLevel | undefined {
    return normalizeIsolationLevel(this.service?.settings.isolationLevel);
  }

  protected override isActive(): boolean {
    return this.transactionHost.isTransactionActive();
  }

  protected override translate(error: unknown): unknown {
    return isDatabaseError(error) ? mapTypeOrmError(error, this.service?.dataSource.options.type) : error;
  }

  protected override async execute<T>(work: () => Promise<T>, request: TransactionRequest): Promise<T> {
    if (request.propagation === 'nested' && this.service?.settings.dialect === 'starrocks') {
      throw new InvalidArgumentError(
        { reason: 'savepoint_not_supported' },
        { message: 'StarRocks does not support savepoint transactions' },
      );
    }
    const propagation = PROPAGATION[request.propagation];
    const { isolationLevel } = request;
    const transaction = (): Promise<T> =>
      isolationLevel === undefined
        ? this.transactionHost.withTransaction(propagation, work)
        : this.transactionHost.withTransaction(propagation, { isolationLevel }, work);
    return this.cls.isActive() ? transaction() : this.cls.run(transaction);
  }
}
