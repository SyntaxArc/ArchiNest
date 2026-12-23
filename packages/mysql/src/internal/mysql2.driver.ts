import { createPool, createPoolCluster } from 'mysql2';
import type { Pool, PoolConnection, PoolOptions } from 'mysql2';

export function sessionPool(pool: Pool, statements: readonly string[]): Pool {
  if (statements.length === 0) return pool;
  pool.on('connection', (connection: PoolConnection) => {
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
