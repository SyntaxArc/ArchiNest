import { InvalidArgumentError } from '@archinest/core';
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { DEFAULT_MAX_ITEMS, FilterOperation, escapeLike, normalizeSort, validateFilter, validatePagination } from './search.js';
import type { Filter, SearchOptions, SearchResult, Sort } from './search.js';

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

function textPattern(operation: FilterOperation, value: string): string {
  const escaped = escapeLike(value);
  if (operation === FilterOperation.StartsWith) return `${escaped}%`;
  if (operation === FilterOperation.EndsWith) return `%${escaped}`;
  return `%${escaped}%`;
}

const COMPARISONS: Readonly<Partial<Record<FilterOperation, string>>> = {
  [FilterOperation.Equal]: '=',
  [FilterOperation.NotEqual]: '<>',
  [FilterOperation.LessThan]: '<',
  [FilterOperation.LessThanOrEqual]: '<=',
  [FilterOperation.GreaterThan]: '>',
  [FilterOperation.GreaterThanOrEqual]: '>=',
};

export function applyFilter<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>, filter: Filter): SelectQueryBuilder<T> {
  validateFilter(filter);
  const column = resolveField(qb, filter.field);
  const { operation, value } = filter;
  const parameter = nextParameter();
  const comparison = COMPARISONS[operation];
  if (comparison !== undefined) {
    if (value === null) {
      return qb.andWhere(`${column} IS ${operation === FilterOperation.Equal ? '' : 'NOT '}NULL`);
    }
    return qb.andWhere(`${column} ${comparison} :${parameter}`, { [parameter]: value });
  }
  switch (operation) {
    case FilterOperation.IsNull:
      return qb.andWhere(`${column} IS NULL`);
    case FilterOperation.IsNotNull:
      return qb.andWhere(`${column} IS NOT NULL`);
    case FilterOperation.InList:
      return (value as unknown[]).length === 0
        ? qb.andWhere('1 = 0')
        : qb.andWhere(`${column} IN (:...${parameter})`, { [parameter]: value });
    case FilterOperation.NotInList:
      return (value as unknown[]).length === 0
        ? qb
        : qb.andWhere(`${column} NOT IN (:...${parameter})`, { [parameter]: value });
    default: {
      const pattern = textPattern(operation, value as string);
      const insensitive = operation === FilterOperation.ILike || operation === FilterOperation.Contains;
      if (!insensitive) return qb.andWhere(`${column} LIKE :${parameter} ESCAPE '\\'`, { [parameter]: pattern });
      if (isPostgres(qb)) return qb.andWhere(`${column} ILIKE :${parameter} ESCAPE '\\'`, { [parameter]: pattern });
      return qb.andWhere(`LOWER(${column}) LIKE LOWER(:${parameter}) ESCAPE '\\'`, { [parameter]: pattern });
    }
  }
}

export function applySort<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>, sorts: readonly Sort[]): SelectQueryBuilder<T> {
  let first = true;
  for (const sort of sorts) {
    const column = resolveField(qb, sort.field);
    const direction = sort.order === 'desc' ? 'DESC' : 'ASC';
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

async function boundedCount<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>, threshold: number): Promise<{ total: number; estimated: boolean }> {
  const primary = primaryProperty(qb);
  const keys = qb.clone().select(primary, 'archinest_key').distinct(true).orderBy().skip(undefined).take(undefined).limit(undefined).offset(undefined);
  const [sql, parameters] = keys.getQueryAndParameters();
  const manager = qb.connection.manager;
  const counted = (await manager.query(
    `SELECT COUNT(*) AS "count" FROM (${sql} LIMIT ${threshold + 1}) AS "archinest_bounded"`,
    parameters,
  )) as { count: string }[];
  const exact = Number(counted[0]?.count ?? 0);
  if (exact <= threshold) return { total: exact, estimated: false };
  const explained = (await manager.query(`EXPLAIN (FORMAT JSON) ${sql}`, parameters)) as { 'QUERY PLAN': unknown }[];
  return { total: Math.max(planRows(explained[0]?.['QUERY PLAN']), threshold + 1), estimated: true };
}

async function totalFor<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  pageLength: number,
  options: SearchOptions,
  defaultThreshold: number | undefined,
): Promise<{ total: number; estimated: boolean }> {
  const pagination = options.pagination;
  if (pagination === undefined) return { total: pageLength, estimated: false };
  if (pagination.page === 1 && pageLength < pagination.pageSize) return { total: pageLength, estimated: false };
  const threshold = options.countThreshold ?? defaultThreshold;
  const unpaged = qb.clone().orderBy().skip(undefined).take(undefined);
  if (threshold !== undefined && isPostgres(qb)) return boundedCount(unpaged, threshold);
  return { total: await unpaged.getCount(), estimated: false };
}

export interface ExecuteSearchSettings {
  countThreshold?: number;
  maxItems?: number;
}

export async function executeSearch<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  options: SearchOptions = {},
  settings: ExecuteSearchSettings = {},
): Promise<SearchResult<T>> {
  for (const filter of options.filters ?? []) applyFilter(qb, filter);
  if (options.withDeleted === true) qb.withDeleted();
  const sorts = normalizeSort(options.sort);
  if (sorts.length > 0) applySort(qb, sorts);
  const paged = options.pagination;
  if (paged !== undefined) {
    validatePagination(paged, settings.maxItems ?? DEFAULT_MAX_ITEMS);
    if (Object.keys(qb.expressionMap.orderBys).length === 0) {
      qb.orderBy(primaryProperty(qb), 'ASC');
    }
    qb.skip((paged.page - 1) * paged.pageSize).take(paged.pageSize);
  }
  const items = await qb.getMany();
  const { total, estimated } = await totalFor(qb, items.length, options, settings.countThreshold);
  return { items, total, totalEstimated: estimated };
}
