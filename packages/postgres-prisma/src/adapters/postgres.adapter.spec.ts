import { DatabaseConnectionError } from '@archinest/core';
import type { TransactionHost } from '@nestjs-cls/transactional';
import { describe, expect, it, vi } from 'vitest';
import { PostgresAdapter } from './postgres.adapter.js';

function build(query: (sql: string, ...values: unknown[]) => Promise<unknown>): PostgresAdapter {
  const host = { tx: { $queryRawUnsafe: vi.fn(query) }, isTransactionActive: () => false } as unknown as TransactionHost;
  return new PostgresAdapter(host as never);
}

describe('PostgresAdapter', () => {
  it('runs SQL with its parameters and returns the rows', async () => {
    const adapter = build(async (sql, ...values) => [{ sql, values }]);

    expect(await adapter.execute('SELECT $1', [7])).toEqual([{ sql: 'SELECT $1', values: [7] }]);
    expect(await adapter.scalars('SELECT 1')).toEqual(['SELECT 1']);
  });

  it('reports up with the time the database took', async () => {
    const adapter = build(async () => [{ '?column?': 1 }]);

    const report = await adapter.check();

    expect(report['database']?.status).toBe('up');
    expect(report['database']?.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('reports down with the code of the failure under the key it is given', async () => {
    const adapter = build(async () => {
      throw new DatabaseConnectionError(undefined, { message: 'db.internal:5432 refused the connection' });
    });

    const report = await adapter.check('orders');

    expect(report['orders']).toMatchObject({ status: 'down', code: 'DATABASE_CONNECTION_ERROR' });
    expect(JSON.stringify(report)).not.toContain('db.internal');
  });
});
