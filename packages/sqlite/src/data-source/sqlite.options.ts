import { normalizeIsolationLevel } from '@archinest/core';
import type { SQLiteConfigSection } from '@archinest/core';
import type { DataSourceOptions } from 'typeorm';
import type { BetterSqlite3DataSourceOptions } from 'typeorm/driver/better-sqlite3/BetterSqlite3DataSourceOptions.js';
import { nodeSqliteDriver } from '../internal/node-sqlite.driver.js';

export type SQLiteOverrides = Partial<Omit<BetterSqlite3DataSourceOptions, 'type' | 'driver'>>;

export interface SQLiteSourceInput {
  config: SQLiteConfigSection;
  entities?: BetterSqlite3DataSourceOptions['entities'];
  migrations?: BetterSqlite3DataSourceOptions['migrations'];
  subscribers?: BetterSqlite3DataSourceOptions['subscribers'];
  overrides?: SQLiteOverrides;
}

const DEFAULT_TIMEOUT_SECONDS = 5;

export function sqliteBusyTimeoutMs(config: SQLiteConfigSection): number {
  return (config.TIMEOUT ?? DEFAULT_TIMEOUT_SECONDS) * 1000;
}

export function buildSQLiteDataSourceOptions(input: SQLiteSourceInput): DataSourceOptions {
  const { config } = input;
  const isolationLevel = normalizeIsolationLevel(config.ISOLATION_LEVEL);
  return {
    database: config.DATABASE,
    synchronize: config.SYNCHRONIZE,
    migrationsRun: config.MIGRATIONS_RUN,
    migrationsTableName: config.MIGRATIONS_TABLE,
    logging: config.ECHO,
    ...(isolationLevel === 'SERIALIZABLE' || isolationLevel === 'READ UNCOMMITTED' ? { isolationLevel } : {}),
    ...(input.entities === undefined ? {} : { entities: input.entities }),
    ...(input.migrations === undefined ? {} : { migrations: input.migrations }),
    ...(input.subscribers === undefined ? {} : { subscribers: input.subscribers }),
    ...input.overrides,
    type: 'better-sqlite3',
    driver: nodeSqliteDriver({ foreignKeys: config.FOREIGN_KEYS, busyTimeoutMs: sqliteBusyTimeoutMs(config) }),
  };
}
