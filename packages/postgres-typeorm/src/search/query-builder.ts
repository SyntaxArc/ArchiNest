import {
  FilterOperationType,
  InvalidArgumentError,
  SortOrderType,
  countRows,
  escapeLike,
  paginationOffset,
  parsePlanRows,
  validateFilter,
  validatePagination,
} from '@archinest/core';
import type { CountCache, CountStrategy, Filter, SearchQuery, SearchResult, SearchTotal, Sort } from '@archinest/core';
import type { ObjectLiteral, QueryRunner, SelectQueryBuilder } from 'typeorm';
import type { TypeOrmDialect } from '../adapters/typeorm.service.js';
import type { TypeOrmSearchOptions } from '../ports/typeorm.types.js';

const POSTGRES_TYPES: ReadonlySet<string> = new Set(['postgres', 'aurora-postgres', 'cockroachdb']);

function isPostgres(qb: SelectQueryBuilder<ObjectLiteral>): boolean {
  return POSTGRES_TYPES.has(qb.connection.options.type);
}

function resolveField(qb: SelectQueryBuilder<ObjectLiteral>, field: string): string {
  const alias = qb.expressionMap.mainAlias;
  const column = alias?.metadata.findColumnWithPropertyPath(field);
  if (alias === undefined || column === undefined) {
    throw new InvalidArgumentError({ field }, { message: `Unknown field "${field}"` });
  }
  return `${qb.alias}.${column.propertyPath}`;
}

let parameterSequence = 0;

function nextParameter(): string {
  parameterSequence = (parameterSequence + 1) % Number.MAX_SAFE_INTEGER;
  return `archinest_p${parameterSequence}`;
}

function textPattern(operation: FilterOperationType, value: string): string {
  const escaped = escapeLike(value);
  if (operation === FilterOperationType.StartsWith) return `${escaped}%`;
  if (operation === FilterOperationType.EndsWith) return `%${escaped}`;
  return `%${escaped}%`;
}

const COMPARISONS: Readonly<Partial<Record<FilterOperationType, string>>> = {
  [FilterOperationType.Equal]: '=',
  [FilterOperationType.NotEqual]: '<>',
  [FilterOperationType.LessThan]: '<',
  [FilterOperationType.LessThanOrEqual]: '<=',
  [FilterOperationType.GreaterThan]: '>',
  [FilterOperationType.GreaterThanOrEqual]: '>=',
};

const BACKSLASH_LITERAL_TYPES: ReadonlySet<string> = new Set(['mysql', 'mariadb', 'aurora-mysql']);

function escapeClause(qb: SelectQueryBuilder<ObjectLiteral>): string {
  return BACKSLASH_LITERAL_TYPES.has(qb.connection.options.type) ? "ESCAPE '\\\\'" : "ESCAPE '\\'";
}

export function applyFilter<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  filter: Filter,
  dialect?: TypeOrmDialect,
): SelectQueryBuilder<T> {
  validateFilter(filter);
  const column = resolveField(qb, filter.field);
  const { operation, value } = filter;
  const parameter = nextParameter();
  const comparison = COMPARISONS[operation];
  if (comparison !== undefined) {
    if (value === null) {
      return qb.andWhere(`${column} IS ${operation === FilterOperationType.Equal ? '' : 'NOT '}NULL`);
    }
    return qb.andWhere(`${column} ${comparison} :${parameter}`, { [parameter]: value });
  }
  switch (operation) {
    case FilterOperationType.IsNull:
      return qb.andWhere(`${column} IS NULL`);
    case FilterOperationType.IsNotNull:
      return qb.andWhere(`${column} IS NOT NULL`);
    case FilterOperationType.InList:
      return (value as unknown[]).length === 0
        ? qb.andWhere('1 = 0')
        : qb.andWhere(`${column} IN (:...${parameter})`, { [parameter]: value });
    case FilterOperationType.NotInList:
      return (value as unknown[]).length === 0
        ? qb
        : qb.andWhere(`${column} NOT IN (:...${parameter})`, { [parameter]: value });
    default: {
      const pattern = textPattern(operation, value as string);
      const escape = dialect === 'starrocks' ? '' : escapeClause(qb);
      const insensitive = operation === FilterOperationType.ILike || operation === FilterOperationType.Contains;
      if (!insensitive) return qb.andWhere(`${column} LIKE :${parameter} ${escape}`, { [parameter]: pattern });
      if (isPostgres(qb)) return qb.andWhere(`${column} ILIKE :${parameter} ${escape}`, { [parameter]: pattern });
      return qb.andWhere(`LOWER(${column}) LIKE LOWER(:${parameter}) ${escape}`, { [parameter]: pattern });
    }
  }
}

export function applySort<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>, sorts: readonly Sort[]): SelectQueryBuilder<T> {
  let first = true;
  for (const sort of sorts) {
    const column = resolveField(qb, sort.column);
    const direction = sort.order === SortOrderType.Descending ? 'DESC' : 'ASC';
    if (first) qb.orderBy(column, direction);
    else qb.addOrderBy(column, direction);
    first = false;
  }
  return qb;
}

function primaryProperty(qb: SelectQueryBuilder<ObjectLiteral>): string {
  const primary = qb.expressionMap.mainAlias?.metadata.primaryColumns[0];
  if (primary === undefined) throw new InvalidArgumentError(undefined, { message: 'Entity has no primary column' });
  return `${qb.alias}.${primary.propertyPath}`;
}

function queryBeside<Row>(qb: SelectQueryBuilder<ObjectLiteral>, sql: string, parameters: unknown[]): Promise<Row[]> {
  const { queryRunner } = qb as unknown as { queryRunner?: QueryRunner };
  return qb.connection.query<Row[]>(sql, parameters, queryRunner);
}

async function scalar(qb: SelectQueryBuilder<ObjectLiteral>, sql: string, parameters: unknown[]): Promise<number> {
  const rows = await queryBeside<{ count: string | number }>(qb, sql, parameters);
  return Number(rows[0]?.count ?? 0);
}

function countStrategy<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>): CountStrategy {
  const primary = primaryProperty(qb);
  const keys = qb.clone().select(primary, 'archinest_key').distinct(true).orderBy().skip(undefined).take(undefined).limit(undefined).offset(undefined);
  const [sql, parameters] = keys.getQueryAndParameters();
  return {
    exact: () => qb.getCount(),
    bounded: (limit) => scalar(qb, `SELECT COUNT(*) AS count FROM (${sql} LIMIT ${limit}) AS archinest_bounded`, parameters),
    ...(isPostgres(qb)
      ? {
          estimate: async () => {
            const explained = await queryBeside<{ 'QUERY PLAN': unknown }>(qb, `EXPLAIN (FORMAT JSON) ${sql}`, parameters);
            return parsePlanRows(explained[0]?.['QUERY PLAN']);
          },
        }
      : {}),
  };
}

async function totalFor<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  pageLength: number,
  query: SearchQuery,
  options: TypeOrmSearchOptions,
  settings: ExecuteSearchSettings,
): Promise<SearchTotal> {
  const pagination = query.pagination;
  if (pagination === undefined) return { totalCount: pageLength, estimated: false };
  if (pagination.page === 1 && pageLength < pagination.pageSize) return { totalCount: pageLength, estimated: false };
  const threshold = options.countThreshold ?? settings.countThreshold;
  const unpaged = qb.clone().orderBy().skip(undefined).take(undefined);
  const count = (): Promise<SearchTotal> => countRows(countStrategy(unpaged), threshold);
  if (settings.countCache === undefined) return count();
  const [sql, parameters] = unpaged.getQueryAndParameters();
  return settings.countCache.total(JSON.stringify([sql, parameters, threshold ?? null]), count);
}

export interface ExecuteSearchSettings {
  dialect?: TypeOrmDialect;
  countThreshold?: number;
  maxItems?: number;
  countCache?: CountCache;
}

export async function executeSearch<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  query: SearchQuery = {},
  options: TypeOrmSearchOptions = {},
  settings: ExecuteSearchSettings = {},
): Promise<SearchResult<T>> {
  for (const filter of query.filters ?? []) applyFilter(qb, filter, settings.dialect);
  if (options.withDeleted === true) qb.withDeleted();
  const sorts = query.sort ?? [];
  if (sorts.length > 0) applySort(qb, sorts);
  const paged = query.pagination;
  if (paged !== undefined) {
    validatePagination(paged, settings.maxItems);
    if (Object.keys(qb.expressionMap.orderBys).length === 0) {
      qb.orderBy(primaryProperty(qb), 'ASC');
    }
    qb.skip(paginationOffset(paged)).take(paged.pageSize);
  }
  const items = await qb.getMany();
  const { totalCount, estimated } = await totalFor(qb, items.length, query, options, settings);
  return { items, totalCount, totalCountEstimated: estimated };
}
