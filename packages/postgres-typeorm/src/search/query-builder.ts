import {
  DEFAULT_MAX_ITEMS,
  FilterOperationType,
  InvalidArgumentError,
  SortOrderType,
  escapeLike,
  paginationOffset,
  validateFilter,
  validatePagination,
} from '@archinest/core';
import type { Filter, SearchQuery, SearchResult, Sort } from '@archinest/core';
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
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

export function applyFilter<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>, filter: Filter): SelectQueryBuilder<T> {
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
      const escape = escapeClause(qb);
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

function planRows(plan: unknown): number {
  const rows = Array.isArray(plan) ? (plan[0] as { Plan?: { 'Plan Rows'?: number } } | undefined)?.Plan?.['Plan Rows'] : undefined;
  return typeof rows === 'number' ? rows : 0;
}

async function boundedCount<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>, threshold: number): Promise<{ totalCount: number; estimated: boolean }> {
  const primary = primaryProperty(qb);
  const keys = qb.clone().select(primary, 'archinest_key').distinct(true).orderBy().skip(undefined).take(undefined).limit(undefined).offset(undefined);
  const [sql, parameters] = keys.getQueryAndParameters();
  const manager = qb.connection.manager;
  const counted = (await manager.query(
    `SELECT COUNT(*) AS "count" FROM (${sql} LIMIT ${threshold + 1}) AS "archinest_bounded"`,
    parameters,
  )) as { count: string }[];
  const exact = Number(counted[0]?.count ?? 0);
  if (exact <= threshold) return { totalCount: exact, estimated: false };
  const explained = (await manager.query(`EXPLAIN (FORMAT JSON) ${sql}`, parameters)) as { 'QUERY PLAN': unknown }[];
  return { totalCount: Math.max(planRows(explained[0]?.['QUERY PLAN']), threshold + 1), estimated: true };
}

async function totalFor<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  pageLength: number,
  query: SearchQuery,
  options: TypeOrmSearchOptions,
  defaultThreshold: number | undefined,
): Promise<{ totalCount: number; estimated: boolean }> {
  const pagination = query.pagination;
  if (pagination === undefined) return { totalCount: pageLength, estimated: false };
  if (pagination.page === 1 && pageLength < pagination.pageSize) return { totalCount: pageLength, estimated: false };
  const threshold = options.countThreshold ?? defaultThreshold;
  const unpaged = qb.clone().orderBy().skip(undefined).take(undefined);
  if (threshold !== undefined && isPostgres(qb)) return boundedCount(unpaged, threshold);
  return { totalCount: await unpaged.getCount(), estimated: false };
}

export interface ExecuteSearchSettings {
  countThreshold?: number;
  maxItems?: number;
}

export async function executeSearch<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  query: SearchQuery = {},
  options: TypeOrmSearchOptions = {},
  settings: ExecuteSearchSettings = {},
): Promise<SearchResult<T>> {
  for (const filter of query.filters ?? []) applyFilter(qb, filter);
  if (options.withDeleted === true) qb.withDeleted();
  const sorts = query.sort ?? [];
  if (sorts.length > 0) applySort(qb, sorts);
  const paged = query.pagination;
  if (paged !== undefined) {
    validatePagination(paged, settings.maxItems ?? DEFAULT_MAX_ITEMS);
    if (Object.keys(qb.expressionMap.orderBys).length === 0) {
      qb.orderBy(primaryProperty(qb), 'ASC');
    }
    qb.skip(paginationOffset(paged)).take(paged.pageSize);
  }
  const items = await qb.getMany();
  const { totalCount, estimated } = await totalFor(qb, items.length, query, options, settings.countThreshold);
  return { items, totalCount, totalCountEstimated: estimated };
}
