import { StarRocksConfigSection } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { buildStarRocksDataSourceOptions, starRocksSessionStatements } from './data-source/starrocks.options.js';
import { toTypeOrmOptions } from './starrocks.module.js';

describe('StarRocks data source options', () => {
  const config = new StarRocksConfigSection();

  it('pins SQL transactions and READ COMMITTED on every session', () => {
    expect(starRocksSessionStatements(config)).toEqual([
      'SET enable_sql_transaction = TRUE',
      "SET time_zone = '+00:00'",
      'SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED',
    ]);
  });

  it('uses the MySQL protocol port and timeout defaults', () => {
    expect(buildStarRocksDataSourceOptions({ config })).toMatchObject({ type: 'mysql', port: 9030, connectTimeout: 10000 });
  });

  it('marks the TypeORM options with the StarRocks dialect', () => {
    expect(toTypeOrmOptions({ config })).toMatchObject({ dialect: 'starrocks', sessionIsolationLevel: 'READ COMMITTED' });
  });
});
