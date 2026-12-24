import { Injectable } from '@nestjs/common';
import { TransactionRunner, InvalidArgumentError } from '@archinest/core';
import type { TransactionOptions, TransactionPropagation } from '@archinest/core';
import { Propagation, TransactionHost } from '@nestjs-cls/transactional';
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
export class TypeOrmTransactionRunner extends TransactionRunner {
  constructor(
    private readonly transactionHost: TransactionHost,
    private readonly cls: ClsService,
    private readonly service?: TypeOrmService,
  ) {
    super();
  }

  async run<T>(work: () => Promise<T>, options?: TransactionOptions): Promise<T> {
    if (options?.propagation === 'nested' && this.service?.settings.dialect === 'starrocks') {
      throw new InvalidArgumentError(
        { reason: 'savepoint_not_supported' },
        { message: 'StarRocks does not support savepoint transactions' },
      );
    }
    const propagation = PROPAGATION[options?.propagation ?? 'required'];
    const execute = (): Promise<T> => this.transactionHost.withTransaction(propagation, work);
    try {
      return await (this.cls.isActive() ? execute() : this.cls.run(execute));
    } catch (error) {
      throw isDatabaseError(error) ? mapTypeOrmError(error) : error;
    }
  }
}
