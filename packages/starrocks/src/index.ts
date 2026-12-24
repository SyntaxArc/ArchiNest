export { StarRocksModule } from './starrocks.module.js';
export type { StarRocksModuleAsyncOptions, StarRocksModuleOptions } from './starrocks.module.js';
export { buildStarRocksDataSourceOptions, starRocksSessionStatements } from './data-source/starrocks.options.js';
export type { MySQLSourceInput as StarRocksSourceInput } from '@archinest/mysql';
export {
  PortableBaseEntity as StarRocksBaseEntity,
  PortableDeletableEntity as StarRocksDeletableEntity,
  PortableUpdatableEntity as StarRocksUpdatableEntity,
  InMemoryTransactionRunner,
  InMemoryTypeOrmAdapter,
  TypeOrmAdapter,
  TypeOrmAdapterPort,
  TypeOrmTransactionRunner,
  getDataSourceToken,
  getTypeOrmAdapterToken,
  getTypeOrmServiceToken,
  isDatabaseError,
  mapTypeOrmError,
} from '@archinest/postgres-typeorm';
