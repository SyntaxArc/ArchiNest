import 'reflect-metadata';
import { FilterOperationType as Op, InvalidArgumentError, OutOfRangeError, SortOrderType } from '@archinest/core';
import { Column, DataSource, Entity } from 'typeorm';
import type { QueryRunner, SelectQueryBuilder } from 'typeorm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TypeOrmDeletableEntity } from '../entities/typeorm.entities.js';
import { applyFilter, applySort, executeSearch } from './query-builder.js';

@Entity('customers')
class Customer extends TypeOrmDeletableEntity {
  @Column()
  fullName!: string;

  @Column({ type: 'int', nullable: true })
  age!: number | null;
}

let dataSource: DataSource;

beforeAll(async () => {
  dataSource = new DataSource({ type: 'postgres', entities: [Customer] });
  await (dataSource as unknown as { buildMetadatas(): Promise<void> }).buildMetadatas();
});

function builder(): SelectQueryBuilder<Customer> {
  return dataSource.getRepository(Customer).createQueryBuilder('c');
}

function sqlOf(qb: SelectQueryBuilder<Customer>): { sql: string; parameters: unknown[] } {
  const [sql, parameters] = qb.getQueryAndParameters();
  return { sql, parameters };
}

describe('applyFilter', () => {
  it('uses bound parameters and column names for comparisons', () => {
    const { sql, parameters } = sqlOf(applyFilter(builder(), { field: 'fullName', operation: Op.Equal, value: "x'; DROP" }));

    expect(sql).toContain('"c"."fullName"');
    expect(sql).toContain('= $1');
    expect(sql).not.toContain('DROP');
    expect(parameters).toEqual(["x'; DROP"]);
  });

  it.each([
    [Op.NotEqual, '<>'],
    [Op.LessThan, '<'],
    [Op.LessThanOrEqual, '<='],
    [Op.GreaterThan, '>'],
    [Op.GreaterThanOrEqual, '>='],
  ])('renders %s', (operation, symbol) => {
    const { sql } = sqlOf(applyFilter(builder(), { field: 'age', operation, value: 3 }));

    expect(sql).toContain(`"c"."age" ${symbol} $1`);
  });

  it.each([Op.Equal, Op.NotEqual, Op.LessThan, Op.InList, Op.NotInList, Op.Like, Op.ILike, Op.Contains])(
    'skips a %s filter without a value',
    (operation) => {
      expect(sqlOf(applyFilter(builder(), { field: 'age', operation, value: null })).parameters).toEqual([]);
    },
  );

  it('renders list, null and empty-list filters', () => {
    expect(sqlOf(applyFilter(builder(), { field: 'age', operation: Op.InList, value: [1, 2] })).sql).toContain('IN ($1, $2)');
    expect(sqlOf(applyFilter(builder(), { field: 'age', operation: Op.NotInList, value: [1] })).sql).toContain('NOT IN ($1)');
    expect(sqlOf(applyFilter(builder(), { field: 'age', operation: Op.InList, value: [] })).sql).toContain('1 = 0');
    expect(sqlOf(applyFilter(builder(), { field: 'age', operation: Op.NotInList, value: [] })).sql).not.toContain('NOT IN');
    expect(sqlOf(applyFilter(builder(), { field: 'age', operation: Op.IsNull })).sql).toContain('"c"."age" IS NULL');
    expect(sqlOf(applyFilter(builder(), { field: 'age', operation: Op.IsNotNull })).sql).toContain('IS NOT NULL');
  });

  it('escapes wildcards and picks the right pattern for text filters', () => {
    const like = sqlOf(applyFilter(builder(), { field: 'fullName', operation: Op.Like, value: '50%' }));
    const starts = sqlOf(applyFilter(builder(), { field: 'fullName', operation: Op.StartsWith, value: 'a_' }));
    const ends = sqlOf(applyFilter(builder(), { field: 'fullName', operation: Op.EndsWith, value: 'z' }));

    expect(like.sql).toContain("LIKE $1 ESCAPE '\\'");
    expect(like.parameters).toEqual(['%50\\%%']);
    expect(starts.parameters).toEqual(['a\\_%']);
    expect(ends.parameters).toEqual(['%z']);
  });

  it('ignores case only for ILIKE', () => {
    const contains = sqlOf(applyFilter(builder(), { field: 'fullName', operation: Op.Contains, value: 'a' }));
    const insensitive = sqlOf(applyFilter(builder(), { field: 'fullName', operation: Op.ILike, value: 'a' }));

    expect(contains.sql).toContain('"c"."fullName" LIKE $1');
    expect(insensitive.sql).toContain('"c"."fullName" ILIKE $1');
  });

  it('writes numbers and dates into LIKE patterns as text', () => {
    const number = applyFilter(builder(), { field: 'fullName', operation: Op.Contains, value: 7 });
    const date = applyFilter(builder(), { field: 'fullName', operation: Op.StartsWith, value: new Date('2026-01-02T00:00:00Z') });

    expect(sqlOf(number).parameters).toEqual(['%7%']);
    expect(sqlOf(date).parameters).toEqual(['2026-01-02 00:00:00%']);
  });

  it('rejects unknown fields instead of splicing them into SQL', () => {
    expect(() => applyFilter(builder(), { field: 'fullName; DROP TABLE x', operation: Op.Equal, value: 1 })).toThrow(
      InvalidArgumentError,
    );
  });

  it('combines several filters with AND and distinct parameters', () => {
    const qb = builder();
    applyFilter(qb, { field: 'age', operation: Op.GreaterThan, value: 1 });
    applyFilter(qb, { field: 'age', operation: Op.LessThan, value: 9 });

    const { sql, parameters } = sqlOf(qb);

    expect(sql).toMatch(/"c"."age" > \$1 AND "c"."age" < \$2/);
    expect(parameters).toEqual([1, 9]);
  });
});

describe('applySort', () => {
  it('orders by several fields', () => {
    const qb = builder();
    applySort(qb, [
      { column: 'fullName', order: SortOrderType.Descending },
      { column: 'age' },
    ]);

    expect(sqlOf(qb).sql).toContain('ORDER BY "c"."fullName" DESC, "c"."age" ASC');
  });

  it('rejects unknown sort fields', () => {
    expect(() => applySort(builder(), [{ column: 'nope' }])).toThrow(InvalidArgumentError);
    expect(() => applySort(builder(), [{ column: 'author.nope' }])).toThrow(InvalidArgumentError);
  });

  it('rejects an unknown sort order', () => {
    expect(() => applySort(builder(), [{ column: 'age', order: 'DOWN' as SortOrderType }])).toThrow(InvalidArgumentError);
  });

  it('keeps the order the query already has', () => {
    const qb = builder().orderBy('c.age', 'ASC');
    applySort(qb, [{ column: 'fullName' }]);

    expect(sqlOf(qb).sql).toContain('ORDER BY "c"."age" ASC, "c"."fullName" ASC');
  });
});

async function searched(qb: SelectQueryBuilder<Customer>, query: Parameters<typeof executeSearch>[1] = {}): Promise<string> {
  let sql = '';
  vi.spyOn(qb, 'getMany').mockImplementation(async () => {
    sql = sqlOf(qb).sql;
    return [];
  });
  await executeSearch(qb, query);
  return sql;
}

describe('default sort', () => {
  it('lists the newest rows first, paginated or not', async () => {
    expect(await searched(builder())).toContain('ORDER BY "c"."createdAt" DESC');
    expect(await searched(builder(), { pagination: { page: 1, pageSize: 5 } })).toContain(
      'ORDER BY "c"."createdAt" DESC, "c"."uuid" ASC',
    );
  });

  it('leaves a sorted or ordered query alone', async () => {
    expect(await searched(builder(), { sort: [{ column: 'age' }] })).not.toContain('"createdAt" DESC');
    expect(await searched(builder().orderBy('c.age', 'ASC'))).not.toContain('"createdAt" DESC');
  });
});

describe('executeSearch', () => {
  it('rejects invalid pagination before touching the database', async () => {
    await expect(executeSearch(builder(), { pagination: { page: 0, pageSize: 10 } })).rejects.toThrow(InvalidArgumentError);
  });

  it('rejects invalid filters before touching the database', async () => {
    await expect(executeSearch(builder(), { filters: [{ field: 'age', operation: Op.InList, value: 1 }] })).rejects.toThrow(
      InvalidArgumentError,
    );
  });

  it('rejects pagination beyond the maximum number of items with an OutOfRangeError', async () => {
    await expect(executeSearch(builder(), { pagination: { page: 101, pageSize: 100 } })).rejects.toThrow(OutOfRangeError);
    await expect(
      executeSearch(builder(), { pagination: { page: 3, pageSize: 5 } }, {}, { maxItems: 10 }),
    ).rejects.toThrow(OutOfRangeError);
  });
});

describe('totals of a grouped search', () => {
  it('counts the groups of the whole query', async () => {
    const statements: string[] = [];
    const queryRunner = {
      query: async (sql: string) => {
        statements.push(sql);
        return [{ count: '2' }];
      },
    } as unknown as QueryRunner;
    const qb = dataSource.getRepository(Customer).createQueryBuilder('c', queryRunner).groupBy('c.uuid');
    vi.spyOn(qb, 'getMany').mockResolvedValue([new Customer()]);

    const result = await executeSearch(qb, { pagination: { page: 2, pageSize: 1 } });

    expect(result.totalCount).toBe(2);
    expect(statements).toHaveLength(1);
    expect(statements[0]).toMatch(/^SELECT COUNT\(\*\) AS count FROM \(.*GROUP BY "c"."uuid".*\) AS archinest_counted$/);
  });
});

describe('totals of a search inside a transaction', () => {
  it('counts and estimates with the query runner of the builder', async () => {
    const statements: string[] = [];
    const queryRunner = {
      query: async (sql: string) => {
        statements.push(sql);
        return sql.startsWith('EXPLAIN') ? [{ 'QUERY PLAN': [{ Plan: { 'Plan Rows': 900 } }] }] : [{ count: '4' }];
      },
    } as unknown as QueryRunner;
    const elsewhere = vi.spyOn(dataSource, 'createQueryRunner');
    const qb = dataSource.getRepository(Customer).createQueryBuilder('c', queryRunner);
    vi.spyOn(qb, 'getMany').mockResolvedValue([new Customer()]);

    const result = await executeSearch(qb, { pagination: { page: 2, pageSize: 1 } }, { countThreshold: 3 });

    expect(result).toMatchObject({ totalCount: 900, totalCountEstimated: true });
    expect(statements.map((sql) => sql.split(' ')[0])).toEqual(['SELECT', 'EXPLAIN']);
    expect(elsewhere).not.toHaveBeenCalled();
    elsewhere.mockRestore();
  });
});
