import { InvalidArgumentError } from '@archinest/core';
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

const IMMUTABLE_FIELDS = ['uuid', 'createdAt', 'updatedAt', 'deletedAt'] as const;

export function assertMutableChanges(changes: object): void {
  for (const field of IMMUTABLE_FIELDS) {
    if (field in changes) throw new InvalidArgumentError({ field }, { message: `${field} cannot be changed` });
  }
}
