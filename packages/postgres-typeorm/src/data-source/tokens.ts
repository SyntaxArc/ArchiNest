import { isDefaultDatabase } from '@archinest/core';
import { DataSource } from 'typeorm';
import { TypeOrmAdapter } from '../adapters/typeorm.adapter.js';
import { TypeOrmService } from '../adapters/typeorm.service.js';

export function getTypeOrmAdapterToken(name?: string): typeof TypeOrmAdapter | string {
  return isDefaultDatabase(name) ? TypeOrmAdapter : `ArchiNestTypeOrmAdapter:${name}`;
}

export function getTypeOrmServiceToken(name?: string): typeof TypeOrmService | string {
  return isDefaultDatabase(name) ? TypeOrmService : `ArchiNestTypeOrmService:${name}`;
}

export function getDataSourceToken(name?: string): typeof DataSource | string {
  return isDefaultDatabase(name) ? DataSource : `ArchiNestDataSource:${name}`;
}
