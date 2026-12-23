import { describe, expect, it } from 'vitest';
import { BaseConfig } from '../base.config.js';
import { buildConfig } from '../env-loader.js';
import { MySQLConfigSection } from './mysql.section.js';
import { SQLiteConfigSection } from './sqlite.section.js';
import { StarRocksConfigSection } from './starrocks.section.js';
import { TypeOrmConfigSection } from './typeorm.section.js';

class SqlConfig extends BaseConfig {
  override POSTGRES = new TypeOrmConfigSection();
}

function thresholds(config: SqlConfig): number[] {
  return [config.POSTGRES, config.SQLITE, config.MYSQL, config.STARROCKS].map((section) => section.COUNT_THRESHOLD);
}

describe('COUNT_THRESHOLD', () => {
  it('is filled from PAGINATION.MAX_ITEMS when unset', () => {
    expect(thresholds(buildConfig(SqlConfig, { PAGINATION__MAX_ITEMS: '250' }))).toEqual([250, 250, 250, 250]);
  });

  it('keeps a value set in the environment, including one equal to the default', () => {
    const config = buildConfig(SqlConfig, {
      PAGINATION__MAX_ITEMS: '250',
      POSTGRES__COUNT_THRESHOLD: '10000',
      SQLITE__COUNT_THRESHOLD: '7',
    });
    expect(thresholds(config)).toEqual([10000, 7, 250, 250]);
  });

  it('keeps a value set by customize or a replaced section', () => {
    class Customised extends SqlConfig {
      override MYSQL = Object.assign(new MySQLConfigSection(), { COUNT_THRESHOLD: 10000 });

      override customize(): void {
        this.SQLITE.COUNT_THRESHOLD = 10000;
        this.PAGINATION.MAX_ITEMS = 300;
      }
    }
    expect(thresholds(buildConfig(Customised, {}))).toEqual([300, 10000, 10000, 300]);
  });

  it('defaults to 10000 on a section built on its own', () => {
    const sections = [new TypeOrmConfigSection(), new SQLiteConfigSection(), new StarRocksConfigSection()];
    expect(sections.map((section) => section.COUNT_THRESHOLD)).toEqual([10000, 10000, 10000]);
    expect(Object.keys(sections[0] as object)).toContain('COUNT_THRESHOLD');
  });
});
