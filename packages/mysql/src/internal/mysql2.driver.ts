import { createPool, createPoolCluster } from 'mysql2';
import type { Pool, PoolConnection, PoolOptions } from 'mysql2';
import { withMicrosecondTimestamps } from './timestamp-precision.js';

export function preciseConnection(connection: PoolConnection): PoolConnection {
  const query = connection.query.bind(connection) as (...args: unknown[]) => unknown;
  connection.query = ((sql: unknown, ...rest: unknown[]) =>
    query(typeof sql === 'string' ? withMicrosecondTimestamps(sql) : sql, ...rest)) as PoolConnection['query'];
  return connection;
}

export function sessionPool(pool: Pool, statements: readonly string[]): Pool {
  pool.on('connection', (connection: PoolConnection) => {
    preciseConnection(connection);
    for (const statement of statements) {
      connection.query(statement, (error) => {
        if (error !== null) connection.destroy();
      });
    }
  });
  return pool;
}

export function boundedPool(pool: Pool, timeoutMs: number): Pool {
  const getConnection = pool.getConnection.bind(pool);
  pool.getConnection = (done: Parameters<Pool['getConnection']>[0]) => {
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      done(new Error('timeout exceeded when trying to connect'), undefined as unknown as PoolConnection);
    }, timeoutMs);
    getConnection((error, connection) => {
      clearTimeout(timer);
      if (!expired) done(error, connection);
      else if (error === null) connection.release();
    });
  };
  return pool;
}

export function mysql2Driver(statements: readonly string[], acquireTimeoutMs: number) {
  return {
    createPool: (options: PoolOptions): Pool =>
      boundedPool(sessionPool(createPool(options), statements), acquireTimeoutMs),
    createPoolCluster,
  };
}
