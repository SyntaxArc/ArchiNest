import type { BaseEntityProps } from '@archinest/core';

export type EntityClass<T> = new () => T;

export type EntityShape = Pick<BaseEntityProps, 'uuid'>;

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
