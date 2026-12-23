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

  async execute<T = unknown>(sql: string, parameters: readonly unknown[] = []): Promise<T[]> {
    const client = this.transactionHost.tx as unknown as RawQueryable;
    try {
      return (await client.$queryRawUnsafe(sql, ...parameters)) as T[];
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async scalars<T = unknown>(sql: string, parameters: readonly unknown[] = []): Promise<T[]> {
    const rows = await this.execute<Record<string, unknown>>(sql, parameters);
    return rows.map((row) => Object.values(row)[0] as T);
  }

  async explain(sql: string, parameters: readonly unknown[] = []): Promise<unknown> {
    const rows = await this.execute<Record<string, unknown>>(`EXPLAIN (FORMAT JSON) ${sql}`, parameters);
    return rows[0]?.['QUERY PLAN'];
  }

  async estimateRows(sql: string, parameters: readonly unknown[] = []): Promise<number | null> {
    return parsePlanRows(await this.explain(sql, parameters));
  }

  get isInTransaction(): boolean {
    return this.transactionHost.isTransactionActive();
  }
}
