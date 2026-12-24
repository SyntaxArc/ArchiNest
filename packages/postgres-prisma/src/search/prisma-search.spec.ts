import { CountCache, FilterOperationType as Op, InvalidArgumentError, OutOfRangeError, SortOrderType } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { searchPrisma } from './prisma-search.js';
import type { PrismaDelegateLike } from './prisma-search.js';

interface Recorder {
  delegate: PrismaDelegateLike;
  finds: object[];
  counts: object[];
}

function fake(rows: unknown[] = [], total = rows.length, failWith?: unknown): Recorder {
  const finds: object[] = [];
  const counts: object[] = [];
  const delegate: PrismaDelegateLike = {
    async findMany(args) {
      finds.push(args);
      if (failWith !== undefined) throw failWith;
      return rows;
    },
    async count(args) {
      counts.push(args);
      return total;
    },
  };
  return { delegate, finds, counts };
}

function whereOf(filter: { field: string; operation: Op; value?: unknown }): Promise<unknown> {
  const recorder = fake();
  return searchPrisma(recorder.delegate, { filters: [filter] }).then(() => (recorder.finds[0] as { where: unknown }).where);
}

describe('searchPrisma where', () => {
  it('sends an empty where without a query', async () => {
    const { delegate, finds } = fake();

    await searchPrisma(delegate);

    expect(finds).toEqual([{ where: {} }]);
  });

  it.each([
    [{ field: 'rank', operation: Op.Equal, value: 3 }, { rank: 3 }],
    [{ field: 'rank', operation: Op.NotEqual, value: 3 }, { rank: { not: 3 } }],
    [{ field: 'rank', operation: Op.LessThan, value: 3 }, { rank: { lt: 3 } }],
    [{ field: 'rank', operation: Op.LessThanOrEqual, value: 3 }, { rank: { lte: 3 } }],
    [{ field: 'rank', operation: Op.GreaterThan, value: 3 }, { rank: { gt: 3 } }],
    [{ field: 'rank', operation: Op.GreaterThanOrEqual, value: 3 }, { rank: { gte: 3 } }],
    [{ field: 'rank', operation: Op.InList, value: [1, 2] }, { rank: { in: [1, 2] } }],
    [{ field: 'rank', operation: Op.NotInList, value: [1, 2] }, { rank: { notIn: [1, 2] } }],
    [{ field: 'nickname', operation: Op.IsNull }, { nickname: null }],
    [{ field: 'nickname', operation: Op.IsNotNull }, { nickname: { not: null } }],
    [{ field: 'email', operation: Op.Like, value: 'a' }, { email: { contains: 'a' } }],
    [{ field: 'email', operation: Op.ILike, value: 'a' }, { email: { contains: 'a', mode: 'insensitive' } }],
    [{ field: 'email', operation: Op.Contains, value: 'a' }, { email: { contains: 'a' } }],
    [{ field: 'rank', operation: Op.LessThan, value: undefined }, {}],
    [{ field: 'email', operation: Op.Contains, value: 7 }, { email: { contains: '7' } }],
    [{ field: 'email', operation: Op.StartsWith, value: 'a' }, { email: { startsWith: 'a' } }],
    [{ field: 'email', operation: Op.EndsWith, value: 'a' }, { email: { endsWith: 'a' } }],
    [{ field: 'nickname', operation: Op.Equal, value: null }, {}],
  ])('translates %j', async (filter, expected) => {
    expect(await whereOf(filter)).toEqual(expected);
  });

  it('escapes LIKE wildcards in text operations', async () => {
    expect(await whereOf({ field: 'email', operation: Op.Contains, value: '50%_a\\' })).toEqual({
      email: { contains: '50\\%\\_a\\\\' },
    });
    expect(await whereOf({ field: 'email', operation: Op.StartsWith, value: '%' })).toEqual({ email: { startsWith: '\\%' } });
  });

  it('keeps a Date value as is', async () => {
    const at = new Date('2026-01-01');

    expect(await whereOf({ field: 'createdAt', operation: Op.GreaterThan, value: at })).toEqual({ createdAt: { gt: at } });
  });

  it('ANDs several filters and the caller where', async () => {
    const { delegate, finds } = fake();

    await searchPrisma(
      delegate,
      { filters: [{ field: 'rank', operation: Op.GreaterThan, value: 1 }, { field: 'email', operation: Op.StartsWith, value: 'a' }] },
      { where: { deletedAt: null } },
    );

    expect(finds[0]).toEqual({
      where: { AND: [{ rank: { gt: 1 } }, { email: { startsWith: 'a' } }, { deletedAt: null }] },
    });
  });

  it('uses the caller where alone when there are no filters', async () => {
    const { delegate, finds } = fake();

    await searchPrisma(delegate, {}, { where: { deletedAt: null } });

    expect(finds[0]).toEqual({ where: { deletedAt: null } });
  });
});

describe('searchPrisma validation', () => {
  it('rejects invalid filters before querying', async () => {
    const { delegate, finds } = fake();

    await expect(searchPrisma(delegate, { filters: [{ field: 'a', operation: Op.InList, value: 1 }] })).rejects.toBeInstanceOf(
      InvalidArgumentError,
    );
    expect(finds).toHaveLength(0);
  });

  it.each(['AND', 'OR', 'NOT'])('rejects the Prisma operator %s as a field name', async (field) => {
    const { delegate, finds } = fake();

    await expect(searchPrisma(delegate, { filters: [{ field, operation: Op.Equal, value: [] }] })).rejects.toBeInstanceOf(
      InvalidArgumentError,
    );
    expect(finds).toHaveLength(0);
  });

  it('rejects plain object values so a filter cannot inject Prisma operators', async () => {
    const { delegate } = fake();

    await expect(
      searchPrisma(delegate, { filters: [{ field: 'posts', operation: Op.Equal, value: { some: { title: 'x' } } }] }),
    ).rejects.toBeInstanceOf(InvalidArgumentError);
    await expect(
      searchPrisma(delegate, { filters: [{ field: 'rank', operation: Op.InList, value: [{ gt: 0 }] }] }),
    ).rejects.toBeInstanceOf(InvalidArgumentError);
  });

  it('rejects invalid pagination and raises OutOfRangeError past the limit', async () => {
    const { delegate, finds } = fake();

    await expect(searchPrisma(delegate, { pagination: { page: 0, pageSize: 10 } })).rejects.toBeInstanceOf(InvalidArgumentError);
    await expect(searchPrisma(delegate, { pagination: { page: 101, pageSize: 100 } })).rejects.toBeInstanceOf(OutOfRangeError);
    await expect(searchPrisma(delegate, { pagination: { page: 3, pageSize: 5 } }, { maxItems: 10 })).rejects.toBeInstanceOf(
      OutOfRangeError,
    );
    expect(finds).toHaveLength(0);
  });

  it('maps Prisma errors and leaves other errors alone', async () => {
    const prisma = Object.assign(new Error('x'), { name: 'PrismaClientValidationError' });
    const plain = new Error('plain');

    await expect(searchPrisma(fake([], 0, prisma).delegate, {})).rejects.toBeInstanceOf(InvalidArgumentError);
    await expect(searchPrisma(fake([], 0, plain).delegate, {})).rejects.toBe(plain);
  });
});

describe('searchPrisma sort and pagination', () => {
  it('turns sorts into orderBy, ascending by default', async () => {
    const { delegate, finds } = fake();

    await searchPrisma(delegate, {
      sort: [{ column: 'rank', order: SortOrderType.Descending }, { column: 'email' }, { column: 'nickname', order: SortOrderType.Ascending }],
    });

    expect(finds[0]).toEqual({ where: {}, orderBy: [{ rank: 'desc' }, { email: 'asc' }, { nickname: 'asc' }] });
  });

  it('adds skip and take', async () => {
    const { delegate, finds } = fake();

    await searchPrisma(delegate, { pagination: { page: 3, pageSize: 20 }, sort: [{ column: 'rank' }] });

    expect(finds[0]).toEqual({ where: {}, orderBy: [{ rank: 'asc' }], skip: 40, take: 20 });
  });

  it('orders a paginated query without a sort by uuid', async () => {
    const { delegate, finds } = fake();

    await searchPrisma(delegate, { pagination: { page: 1, pageSize: 5 } });

    expect(finds[0]).toEqual({ where: {}, orderBy: [{ uuid: 'asc' }], skip: 0, take: 5 });
  });

  it('orders a paginated query without a sort by the fallback sort column option', async () => {
    const { delegate, finds } = fake();

    await searchPrisma(delegate, { pagination: { page: 2, pageSize: 5 } }, { fallbackSortColumn: 'id' });

    expect(finds[0]).toEqual({ where: {}, orderBy: [{ id: 'asc' }], skip: 5, take: 5 });
  });

  it('prefers an explicit sort over the fallback sort column', async () => {
    const { delegate, finds } = fake();

    await searchPrisma(
      delegate,
      { sort: [{ column: 'rank', order: SortOrderType.Descending }], pagination: { page: 1, pageSize: 5 } },
      { fallbackSortColumn: 'id' },
    );

    expect(finds[0]).toMatchObject({ orderBy: [{ rank: 'desc' }] });
  });

  it('adds no fallback order to an unpaginated query', async () => {
    const { delegate, finds } = fake();

    await searchPrisma(delegate, {}, { fallbackSortColumn: 'id' });

    expect(finds[0]).not.toHaveProperty('orderBy');
  });

  it('sorts newest first when the model has createdAt and no sort is given', async () => {
    const { delegate, finds } = fake();
    const model = { ...delegate, fields: { uuid: {}, createdAt: {} } };

    await searchPrisma(model);
    await searchPrisma(model, { pagination: { page: 1, pageSize: 5 } });

    expect(finds).toEqual([
      { where: {}, orderBy: [{ createdAt: 'desc' }] },
      { where: {}, orderBy: [{ createdAt: 'desc' }, { uuid: 'asc' }], skip: 0, take: 5 },
    ]);
  });

  it('does not order an unpaginated query without a sort', async () => {
    const { delegate, finds } = fake();

    await searchPrisma(delegate, { filters: [] });

    expect(finds[0]).not.toHaveProperty('orderBy');
  });
});

describe('searchPrisma count', () => {
  it('uses the page length without pagination and never counts', async () => {
    const { delegate, counts } = fake([1, 2, 3], 99);

    const result = await searchPrisma(delegate);

    expect(result).toEqual({ items: [1, 2, 3], totalCount: 3, totalCountEstimated: false });
    expect(counts).toHaveLength(0);
  });

  it('skips the count on a short first page', async () => {
    const { delegate, counts } = fake([1, 2], 99);

    const result = await searchPrisma(delegate, { pagination: { page: 1, pageSize: 5 } });

    expect(result).toMatchObject({ totalCount: 2, totalCountEstimated: false });
    expect(counts).toHaveLength(0);
  });

  it('counts with the same where on a full page', async () => {
    const { delegate, counts } = fake([1, 2], 17);

    const result = await searchPrisma(
      delegate,
      { filters: [{ field: 'rank', operation: Op.GreaterThan, value: 1 }], pagination: { page: 1, pageSize: 2 } },
      { where: { deletedAt: null } },
    );

    expect(result).toMatchObject({ totalCount: 17, totalCountEstimated: false });
    expect(counts).toEqual([{ where: { AND: [{ rank: { gt: 1 } }, { deletedAt: null }] } }]);
  });

  it('counts on a later page even when it is short', async () => {
    const { delegate, counts } = fake([1], 11);

    const result = await searchPrisma(delegate, { pagination: { page: 3, pageSize: 5 } });

    expect(result.totalCount).toBe(11);
    expect(counts).toHaveLength(1);
  });
});

describe('searchPrisma counting', () => {
  function counting(matching: number) {
    const counts: { take?: number }[] = [];
    return {
      counts,
      delegate: {
        findMany: () => Promise.resolve([{}, {}]),
        count: (args: { take?: number }) => {
          counts.push(args);
          return Promise.resolve(Math.min(matching, args.take ?? matching));
        },
      },
    };
  }
  const page = { pagination: { page: 1, pageSize: 2 } };

  it('uses the estimate only above the threshold', async () => {
    const above = counting(500);
    const below = counting(5);
    const options = { countThreshold: 10, estimate: () => Promise.resolve(480) };

    await expect(searchPrisma(above.delegate, page, options)).resolves.toMatchObject({ totalCount: 480, totalCountEstimated: true });
    await expect(searchPrisma(below.delegate, page, options)).resolves.toMatchObject({ totalCount: 5, totalCountEstimated: false });
    expect(above.counts.map((args) => args.take)).toEqual([11]);
  });

  it('counts exactly above the threshold without an estimate', async () => {
    const { delegate, counts } = counting(500);

    await expect(searchPrisma(delegate, page, { countThreshold: 10 })).resolves.toMatchObject({ totalCount: 500 });
    expect(counts.map((args) => args.take)).toEqual([11, undefined]);
  });

  it('reuses a cached total for the same model and filter only', async () => {
    const { delegate, counts } = counting(30);
    const cache = new CountCache();

    await searchPrisma(delegate, page, { countCache: { cache, model: 'account' } });
    await searchPrisma(delegate, page, { countCache: { cache, model: 'account' } });
    await searchPrisma(delegate, page, { countCache: { cache, model: 'post' } });

    expect(counts).toHaveLength(2);
  });
});
