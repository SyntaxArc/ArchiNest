import { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { TypeOrmConfigSection } from './typeorm-config.section.js';
import { createCliDataSource, hasPendingMigrations, revertLastMigration, runMigrations } from './migrations.js';

interface Fake {
  dataSource: DataSource;
  initialize: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
  runMigrations: ReturnType<typeof vi.fn>;
  undoLastMigration: ReturnType<typeof vi.fn>;
  showMigrations: ReturnType<typeof vi.fn>;
}

function fake(initialized: boolean): Fake {
  const state = { isInitialized: initialized };
  const initialize = vi.fn(async () => {
    state.isInitialized = true;
  });
  const destroy = vi.fn(async () => {
    state.isInitialized = false;
  });
  const runMigrations = vi.fn(async () => [{ name: 'One1' }, { name: 'Two2' }]);
  const undoLastMigration = vi.fn(async () => undefined);
  const showMigrations = vi.fn(async () => true);
  const dataSource = {
    get isInitialized() {
      return state.isInitialized;
    },
    initialize,
    destroy,
    runMigrations,
    undoLastMigration,
    showMigrations,
  } as unknown as DataSource;
  return { dataSource, initialize, destroy, runMigrations, undoLastMigration, showMigrations };
}

describe('createCliDataSource', () => {
  it('never lets the cli synchronize or auto-run migrations', () => {
    const config = Object.assign(new TypeOrmConfigSection(), { SYNCHRONIZE: true, MIGRATIONS_RUN: true });

    const fromConfig = createCliDataSource({ config, migrations: ['m/*.js'], overrides: { synchronize: true } });
    const fromOptions = createCliDataSource({ type: 'postgres', synchronize: true, migrationsRun: true });

    for (const dataSource of [fromConfig, fromOptions]) {
      expect(dataSource.options.synchronize).toBe(false);
      expect(dataSource.options.migrationsRun).toBe(false);
    }
    expect(fromConfig.options.migrations).toEqual(['m/*.js']);
  });

  it('returns an existing data source as is', () => {
    const existing = new DataSource({ type: 'postgres' });

    expect(createCliDataSource(existing)).toBe(existing);
  });
});

describe('migration helpers', () => {
  it('opens and closes a data source that was not initialized', async () => {
    const { dataSource, initialize, destroy, runMigrations: run } = fake(false);

    expect(await runMigrations(dataSource, 'each')).toEqual(['One1', 'Two2']);

    expect(run).toHaveBeenCalledWith({ transaction: 'each' });
    expect(initialize).toHaveBeenCalledTimes(1);
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('leaves an open data source open', async () => {
    const { dataSource, initialize, destroy, undoLastMigration } = fake(true);

    await revertLastMigration(dataSource);
    expect(await hasPendingMigrations(dataSource)).toBe(true);

    expect(undoLastMigration).toHaveBeenCalledWith({ transaction: 'all' });
    expect(initialize).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
  });

  it('closes the connection and maps the error when a migration fails', async () => {
    const { dataSource, destroy, runMigrations: run } = fake(false);
    run.mockRejectedValueOnce(Object.assign(new Error('x'), { code: '42P07', severity: 'ERROR' }));

    const failure = await runMigrations(dataSource).catch((error: unknown) => error);

    expect((failure as { code: string }).code).toBe('DATABASE_QUERY_ERROR');
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
