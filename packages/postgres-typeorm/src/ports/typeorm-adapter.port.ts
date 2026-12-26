import type { SearchQuery, SearchResult } from '@archinest/core';
import type {
  EntityChanges,
  EntityClass,
  EntityShape,
  EntityValues,
  GetOptions,
  HealthResult,
  TypeOrmSearchOptions,
} from './typeorm.types.js';

export const DEFAULT_HEALTH_KEY = 'database';

export abstract class TypeOrmAdapterPort {
  abstract execute<T = unknown>(sql: string, parameters?: readonly unknown[]): Promise<T>;
  abstract scalars<T = unknown>(sql: string, parameters?: readonly unknown[]): Promise<T[]>;
  abstract explain(sql: string, parameters?: readonly unknown[]): Promise<unknown>;
  abstract create<T extends EntityShape>(entity: T): Promise<T>;
  abstract create<T extends EntityShape>(entity: EntityClass<T>, values: EntityValues<T>): Promise<T>;
  abstract bulkCreate<T extends EntityShape>(entities: readonly T[]): Promise<T[]>;
  abstract bulkCreate<T extends EntityShape>(entity: EntityClass<T>, values: readonly EntityValues<T>[]): Promise<T[]>;
  abstract getByUuid<T extends EntityShape>(entity: EntityClass<T>, uuid: string, options?: GetOptions): Promise<T | null>;
  abstract search<T extends EntityShape>(
    entity: EntityClass<T>,
    query?: SearchQuery,
    options?: TypeOrmSearchOptions,
  ): Promise<SearchResult<T>>;
  abstract update<T extends EntityShape>(entity: EntityClass<T>, uuid: string, changes: EntityChanges<T>): Promise<T | null>;
  abstract delete<T extends EntityShape>(entity: EntityClass<T>, uuid: string): Promise<boolean>;
  abstract bulkDelete<T extends EntityShape>(entity: EntityClass<T>, uuids: readonly string[]): Promise<number>;
  abstract softDelete<T extends EntityShape>(entity: EntityClass<T>, uuid: string): Promise<boolean>;
  abstract restore<T extends EntityShape>(entity: EntityClass<T>, uuid: string): Promise<boolean>;
  abstract check(key?: string, timeoutMs?: number): Promise<HealthResult>;
}
