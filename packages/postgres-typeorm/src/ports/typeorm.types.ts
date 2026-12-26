import { InvalidArgumentError } from '@archinest/core';
import type { BaseEntityProps } from '@archinest/core';

export type EntityClass<T> = new () => T;

export type EntityShape = Pick<BaseEntityProps, 'uuid'>;

export type EntityValues<T> = Partial<T>;

export type EntityChanges<T> = Partial<Omit<T, 'uuid' | 'createdAt' | 'updatedAt' | 'deletedAt'>>;

export interface GetOptions {
  withDeleted?: boolean;
}

export interface TypeOrmSearchOptions {
  withDeleted?: boolean;
  countThreshold?: number;
}

export type HealthStatus = 'up' | 'down';

export interface HealthDetail {
  status: HealthStatus;
  latencyMs?: number;
  code?: string;
  message?: string;
}

export type HealthResult = Record<string, HealthDetail>;

function isEntityClass<T>(value: unknown): value is EntityClass<T> {
  return typeof value === 'function';
}

export function entityFrom<T extends object>(entity: T | EntityClass<T>, values?: EntityValues<T>): T {
  return isEntityClass<T>(entity) ? Object.assign(new entity(), values) : entity;
}

export function entitiesFrom<T extends object>(entities: readonly T[] | EntityClass<T>, values: readonly EntityValues<T>[] = []): T[] {
  return isEntityClass<T>(entities) ? values.map((item) => Object.assign(new entities(), item)) : [...entities];
}

const IMMUTABLE_FIELDS = ['uuid', 'createdAt', 'updatedAt', 'deletedAt'] as const;

export function assertMutableChanges(changes: object): void {
  for (const field of IMMUTABLE_FIELDS) {
    if (field in changes) throw new InvalidArgumentError({ field }, { message: `${field} cannot be changed` });
  }
}
