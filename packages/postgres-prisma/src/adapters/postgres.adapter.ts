import { parsePlanRows } from '@archinest/core';
import { Injectable } from '@nestjs/common';
import { mapPrismaError } from './prisma-error.mapper.js';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { PrismaTransactionalClient, TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import type { PrismaClientLike } from '../ports/prisma-client.port.js';

interface RawQueryable {
  $queryRawUnsafe(query: string, ...values: unknown[]): Promise<Record<string, unknown>[]>;
}

@Injectable()
export class PostgresAdapter<TClient extends PrismaClientLike = PrismaClientLike> {
  constructor(private readonly transactionHost: TransactionHost<TransactionalAdapterPrisma<TClient>>) {}

  get client(): PrismaTransactionalClient<TClient> {
    return this.transactionHost.tx;
  }

  async explain(sql: string, parameters: readonly unknown[] = []): Promise<unknown> {
    const client = this.transactionHost.tx as unknown as RawQueryable;
    try {
      const rows = await client.$queryRawUnsafe(`EXPLAIN (FORMAT JSON) ${sql}`, ...parameters);
      return rows[0]?.['QUERY PLAN'];
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async estimateRows(sql: string, parameters: readonly unknown[] = []): Promise<number | null> {
    return parsePlanRows(await this.explain(sql, parameters));
  }

  get isInTransaction(): boolean {
    return this.transactionHost.isTransactionActive();
  }
}
