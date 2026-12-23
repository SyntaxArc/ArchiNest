import { describe, expect, it, vi } from 'vitest';
import { preciseConnection } from './mysql2.driver.js';
import { withMicrosecondTimestamps } from './timestamp-precision.js';

describe('withMicrosecondTimestamps', () => {
  it('keeps microseconds in the timestamps TypeORM assigns on update and soft delete', () => {
    expect(withMicrosecondTimestamps('UPDATE `a` SET `rank` = ?, `updatedAt` = CURRENT_TIMESTAMP WHERE `uuid` = ?')).toBe(
      'UPDATE `a` SET `rank` = ?, `updatedAt` = CURRENT_TIMESTAMP(6) WHERE `uuid` = ?',
    );
    expect(withMicrosecondTimestamps('UPDATE `a` SET `deletedAt` = CURRENT_TIMESTAMP, `updatedAt` = CURRENT_TIMESTAMP')).toBe(
      'UPDATE `a` SET `deletedAt` = CURRENT_TIMESTAMP(6), `updatedAt` = CURRENT_TIMESTAMP(6)',
    );
  });

  it('leaves explicit precision and other statements alone', () => {
    for (const sql of [
      'UPDATE `a` SET `at` = CURRENT_TIMESTAMP(3)',
      'SELECT `at` = CURRENT_TIMESTAMP FROM `a`',
      'INSERT INTO `a` (`at`) VALUES (CURRENT_TIMESTAMP)',
    ]) {
      expect(withMicrosecondTimestamps(sql)).toBe(sql);
    }
  });
});

describe('preciseConnection', () => {
  it('rewrites the statement and passes the other arguments on', () => {
    const query = vi.fn();
    const connection = preciseConnection({ query } as never);
    const done = (): void => undefined;
    connection.query('UPDATE `a` SET `updatedAt` = CURRENT_TIMESTAMP', [1], done);
    expect(query).toHaveBeenCalledWith('UPDATE `a` SET `updatedAt` = CURRENT_TIMESTAMP(6)', [1], done);
  });
});
