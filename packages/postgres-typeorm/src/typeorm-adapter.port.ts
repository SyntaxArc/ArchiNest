import type { BaseEntityProps, SearchQuery, SearchResult } from '@archinest/core';
import type { HealthResult } from './health.js';
import type { TypeOrmSearchOptions } from './query-builder.js';

export type EntityClass<T> = new () => T;

export type EntityShape = Pick<BaseEntityProps, 'uuid'>;

export type EntityChanges<T> = Partial<Omit<T, 'uuid' | 'createdAt' | 'updatedAt' | 'deletedAt'>>;

export interface GetOptions {
  withDeleted?: boolean;
}

export abstract class TypeOrmAdapterPort {
  abstract create<T extends EntityShape>(entity: T): Promise<T>;
  abstract bulkCreate<T extends EntityShape>(entities: readonly T[]): Promise<T[]>;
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
