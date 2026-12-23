import { buildMySQLDataSourceOptions, mysqlIsolationStatement } from '@archinest/mysql';
import type { MySQLSourceInput } from '@archinest/mysql';
import type { DataSourceOptions } from 'typeorm';

export function starRocksSessionStatements(config: MySQLSourceInput['config']): string[] {
  return [
    'SET enable_sql_transaction = TRUE',
    "SET time_zone = '+00:00'",
    mysqlIsolationStatement(config.ISOLATION_LEVEL),
  ];
}

export function buildStarRocksDataSourceOptions(input: MySQLSourceInput): DataSourceOptions {
  return buildMySQLDataSourceOptions(input, starRocksSessionStatements(input.config));
}
