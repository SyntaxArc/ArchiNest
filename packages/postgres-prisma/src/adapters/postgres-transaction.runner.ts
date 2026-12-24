import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '@archinest/core';
import type { TransactionOptions, TransactionPropagation } from '@archinest/core';
import { Propagation, TransactionHost } from '@nestjs-cls/transactional';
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

@Injectable()
export class PostgresTransactionRunner extends TransactionRunner {
  constructor(
    private readonly transactionHost: TransactionHost,
    private readonly cls: ClsService,
  ) {
    super();
  }

  async run<T>(work: () => Promise<T>, options?: TransactionOptions): Promise<T> {
    const propagation = PROPAGATION[options?.propagation ?? 'required'];
    const execute = (): Promise<T> => this.transactionHost.withTransaction(propagation, work);
    try {
      return await (this.cls.isActive() ? execute() : this.cls.run(execute));
    } catch (error) {
      throw isPrismaError(error) ? mapPrismaError(error) : error;
    }
  }
}
