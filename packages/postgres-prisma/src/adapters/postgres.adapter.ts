import { Injectable } from '@nestjs/common';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { PrismaTransactionalClient, TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import type { PrismaClientLike } from '../ports/prisma-client.port.js';

@Injectable()
export class PostgresAdapter<TClient extends PrismaClientLike = PrismaClientLike> {
  constructor(private readonly transactionHost: TransactionHost<TransactionalAdapterPrisma<TClient>>) {}

  get client(): PrismaTransactionalClient<TClient> {
    return this.transactionHost.tx;
  }

  get isInTransaction(): boolean {
    return this.transactionHost.isTransactionActive();
  }
}
