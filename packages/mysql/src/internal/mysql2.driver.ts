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

export function mysql2Driver(statements: readonly string[]) {
  return {
    createPool: (options: PoolOptions): Pool => sessionPool(createPool(options), statements),
    createPoolCluster,
  };
}
