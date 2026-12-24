import {
  DEFAULT_SORT,
  FilterOperationType,
  InvalidArgumentError,
  countRows,
  escapeLike,
  isIgnoredFilter,
  likeText,
  paginationOffset,
  parsePlanRows,
  sortDirection,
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
  if (isIgnoredFilter(filter)) return qb;
  const { operation, value } = filter;
  const parameter = nextParameter();
  const comparison = COMPARISONS[operation];
  if (comparison !== undefined) return qb.andWhere(`${column} ${comparison} :${parameter}`, { [parameter]: value });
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
      const pattern = textPattern(operation, likeText(value));
      const escape = dialect === 'starrocks' ? '' : escapeClause(qb);
      if (operation !== FilterOperationType.ILike) return qb.andWhere(`${column} LIKE :${parameter} ${escape}`, { [parameter]: pattern });
      if (isPostgres(qb)) return qb.andWhere(`${column} ILIKE :${parameter} ${escape}`, { [parameter]: pattern });
      return qb.andWhere(`LOWER(${column}) LIKE LOWER(:${parameter}) ${escape}`, { [parameter]: pattern });
    }
  }
}

function sortField(qb: SelectQueryBuilder<ObjectLiteral>, column: string): string {
  const [alias, ...path] = column.split('.');
  const join = qb.expressionMap.joinAttributes.find((candidate) => candidate.alias.name === alias);
  const joined = join?.metadata?.findColumnWithPropertyPath(path.join('.'));
  return joined === undefined ? resolveField(qb, column) : `${alias}.${joined.propertyPath}`;
}

export function applySort<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>, sorts: readonly Sort[]): SelectQueryBuilder<T> {
  for (const sort of sorts) {
    qb.addOrderBy(sortField(qb, sort.column), sortDirection(sort) === 'desc' ? 'DESC' : 'ASC');
  }
  return qb;
}

function primaryProperty(qb: SelectQueryBuilder<ObjectLiteral>): string {
  const primary = qb.expressionMap.mainAlias?.metadata.primaryColumns[0];
  if (primary === undefined) throw new InvalidArgumentError(undefined, { message: 'Entity has no primary column' });
  return `${qb.alias}.${primary.propertyPath}`;
}

function isGrouped(qb: SelectQueryBuilder<ObjectLiteral>): boolean {
  return qb.expressionMap.groupBys.length > 0 || qb.expressionMap.havings.length > 0;
}

function applyDefaultSort(qb: SelectQueryBuilder<ObjectLiteral>, paginated: boolean): void {
  if (Object.keys(qb.expressionMap.orderBys).length > 0) return;
  const metadata = qb.expressionMap.mainAlias?.metadata;
  const created = metadata?.findColumnWithPropertyPath(DEFAULT_SORT.column) ?? metadata?.createDateColumn;
  if (created !== undefined && !isGrouped(qb)) qb.addOrderBy(`${qb.alias}.${created.propertyPath}`, 'DESC');
  if (paginated) qb.addOrderBy(primaryProperty(qb), 'ASC');
}

function queryBeside<Row>(qb: SelectQueryBuilder<ObjectLiteral>, sql: string, parameters: unknown[]): Promise<Row[]> {
  const { queryRunner } = qb as unknown as { queryRunner?: QueryRunner };
  return qb.connection.query<Row[]>(sql, parameters, queryRunner);
}

async function scalar(qb: SelectQueryBuilder<ObjectLiteral>, sql: string, parameters: unknown[]): Promise<number> {
  const rows = await queryBeside<{ count: string | number }>(qb, sql, parameters);
  return Number(rows[0]?.count ?? 0);
}

function countKeys<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>): SelectQueryBuilder<T> {
  if (isGrouped(qb)) return qb.clone();
  return qb.clone().select(primaryProperty(qb), 'archinest_key').distinct(true);
}

function countStrategy<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>): CountStrategy {
  const keys = countKeys(qb).orderBy().skip(undefined).take(undefined).limit(undefined).offset(undefined);
  const [sql, parameters] = keys.getQueryAndParameters();
  const countOf = (source: string): Promise<number> =>
    scalar(qb, `SELECT COUNT(*) AS count FROM (${source}) AS archinest_counted`, parameters);
  return {
    exact: () => (isGrouped(qb) ? countOf(sql) : qb.getCount()),
    bounded: (limit) => countOf(`${sql} LIMIT ${limit}`),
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
  const paged = query.pagination;
  if (paged !== undefined) validatePagination(paged, settings.maxItems);
  const sorts = query.sort ?? [];
  if (sorts.length > 0) applySort(qb, sorts);
  else applyDefaultSort(qb, paged !== undefined);
  if (paged !== undefined) qb.skip(paginationOffset(paged)).take(paged.pageSize);
  const items = await qb.getMany();
  const { totalCount, estimated } = await totalFor(qb, items.length, query, options, settings);
  return { items, totalCount, totalCountEstimated: estimated };
}
