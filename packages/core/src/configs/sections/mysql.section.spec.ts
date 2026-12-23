import { describe, expect, it } from 'vitest';
import { MySQLConfigSection } from './mysql.section.js';
import { StarRocksConfigSection } from './starrocks.section.js';

describe('ISOLATION_LEVEL', () => {
  it.each(['', 'REPEATABLE READ', 'read_committed', 'read-uncommitted', 'serializable'])('accepts "%s" on MySQL', (level) => {
    expect(Object.assign(new MySQLConfigSection(), { ISOLATION_LEVEL: level }).validate()).toEqual([]);
  });

  it('reports an unknown level on MySQL', () => {
    expect(Object.assign(new MySQLConfigSection(), { ISOLATION_LEVEL: 'SNAPSHOT' }).validate()).toEqual([
      'MYSQL__ISOLATION_LEVEL must be empty or one of READ UNCOMMITTED, READ COMMITTED, REPEATABLE READ, SERIALIZABLE',
    ]);
  });

  it('accepts only READ COMMITTED on StarRocks and reports it once', () => {
    expect(new StarRocksConfigSection().validate()).toEqual([]);
    expect(Object.assign(new StarRocksConfigSection(), { ISOLATION_LEVEL: 'SNAPSHOT' }).validate()).toEqual([
      'STARROCKS__ISOLATION_LEVEL must be READ COMMITTED',
    ]);
  });
});
