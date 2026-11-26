import type { DataSource, DataSourceOptions } from 'typeorm';
import { createDataSource, isDataSource, isPostgresSourceInput } from './data-source.options.js';
import type { PostgresSourceInput } from './data-source.options.js';
import { mapTypeOrmError } from '../adapters/typeorm-error.mapper.js';

export type MigrationTransactionMode = 'all' | 'each' | 'none';

export function createCliDataSource(source: PostgresSourceInput | DataSourceOptions | DataSource): DataSource {
  if (isDataSource(source)) return source;
  if (isPostgresSourceInput(source)) {
    return createDataSource({
      ...source,
      overrides: { ...source.overrides, synchronize: false, migrationsRun: false },
    });
  }
  return createDataSource({ ...source, synchronize: false, migrationsRun: false } as DataSourceOptions);
}

async function withConnection<T>(dataSource: DataSource, work: () => Promise<T>): Promise<T> {
  const opened = !dataSource.isInitialized;
  try {
    if (opened) await dataSource.initialize();
    return await work();
  } catch (error) {
    throw mapTypeOrmError(error);
  } finally {
    if (opened && dataSource.isInitialized) await dataSource.destroy();
  }
}

export function runMigrations(dataSource: DataSource, transaction: MigrationTransactionMode = 'all'): Promise<string[]> {
  return withConnection(dataSource, async () => (await dataSource.runMigrations({ transaction })).map((migration) => migration.name));
}

export function revertLastMigration(dataSource: DataSource, transaction: MigrationTransactionMode = 'all'): Promise<void> {
  return withConnection(dataSource, () => dataSource.undoLastMigration({ transaction }));
}

export function hasPendingMigrations(dataSource: DataSource): Promise<boolean> {
  return withConnection(dataSource, () => dataSource.showMigrations());
}
