export { TypeOrmModule, createTypeOrmService } from './typeorm.module.js';
export type {
  TypeOrmDataSourceInput,
  TypeOrmModuleAsyncOptions,
  TypeOrmModuleOptions,
  TypeOrmNamedOptions,
  TypeOrmRuntimeOptions,
  TypeOrmSectionInput,
} from './typeorm.module.js';
export { TypeOrmService } from './adapters/typeorm.service.js';
export type { TypeOrmDialect, TypeOrmSettings } from './adapters/typeorm.service.js';
export { TypeOrmAdapter } from './adapters/typeorm.adapter.js';
export { TypeOrmAdapterPort } from './ports/typeorm-adapter.port.js';
export type {
  EntityChanges,
  EntityClass,
  EntityShape,
  EntityValues,
  GetOptions,
  HealthDetail,
  HealthResult,
  HealthStatus,
  TypeOrmSearchOptions,
} from './ports/typeorm.types.js';
export { TypeOrmTransactionRunner } from './adapters/typeorm-transaction.runner.js';
export { InMemoryTransactionRunner, InMemoryTypeOrmAdapter, InMemoryTypeOrmModule } from './mocks/in-memory.adapter.js';
export {
  TypeOrmAdminEntity,
  TypeOrmManagerEntity,
  TypeOrmUpdatableAdminEntity,
  TypeOrmUpdatableManagerEntity,
  TypeOrmDeletableAdminEntity,
  TypeOrmDeletableManagerEntity,
  TypeOrmArchivableAdminEntity,
  TypeOrmArchivableManagerEntity,
  TypeOrmUpdatableManagerAdminEntity,
  TypeOrmArchivableManagerAdminEntity,
  TypeOrmArchivableDeletableAdminEntity,
  TypeOrmArchivableDeletableManagerEntity,
  TypeOrmDeletableManagerAdminEntity,
  TypeOrmArchivableDeletableManagerAdminEntity,
  TypeOrmArchivableDeletableEntity,
  TypeOrmArchivableEntity,
  TypeOrmBaseEntity,
  TypeOrmDeletableEntity,
  TypeOrmUpdatableEntity,
} from './entities/typeorm.entities.js';
export {
  buildPostgresDataSourceOptions,
  createDataSource,
} from './data-source/data-source.options.js';
export type { PostgresOverrides, PostgresSourceInput } from './data-source/data-source.options.js';
export {
  createCliDataSource,
  hasPendingMigrations,
  revertLastMigration,
  runMigrations,
} from './data-source/migrations.js';
export type { MigrationTransactionMode } from './data-source/migrations.js';
export { isDatabaseError, mapTypeOrmError } from './adapters/typeorm-error.mapper.js';
export { applyFilter, applySort, executeSearch } from './search/query-builder.js';
export type { ExecuteSearchSettings } from './search/query-builder.js';
export { getDataSourceToken, getTypeOrmAdapterToken, getTypeOrmServiceToken } from './data-source/tokens.js';
export { PortableBaseEntity, PortableDeletableEntity, PortableUpdatableEntity } from './portable/portable.entities.js';
