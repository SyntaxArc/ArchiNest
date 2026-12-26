export { PostgresAdapter } from './adapters/postgres.adapter.js';
export type { PostgresHealthDetail, PostgresHealthResult } from './adapters/postgres.adapter.js';
export { PostgresTransactionRunner } from './adapters/postgres-transaction.runner.js';
export { PostgresModule } from './postgres.module.js';
export type { PostgresModuleAsyncOptions, PostgresModuleOptions } from './postgres.module.js';
export { PrismaClientRef } from './ports/prisma-client.port.js';
export type { PrismaClientLike } from './ports/prisma-client.port.js';
export { PrismaService } from './adapters/prisma.service.js';
export type { PrismaSettings } from './adapters/prisma.service.js';
export type { PrismaClientSource } from './adapters/prisma-client.factory.js';
export { buildPostgresUrl } from './adapters/postgres-url.js';
export { isPrismaError, mapPrismaError } from './adapters/prisma-error.mapper.js';
export { searchPrisma } from './search/prisma-search.js';
export type { PrismaDelegateLike, PrismaSearchOptions } from './search/prisma-search.js';
export { buildPostgresPoolConfig } from './adapters/pool-config.js';
export type { PostgresPoolConfig } from './adapters/pool-config.js';
export { getPostgresAdapterToken, getPrismaClientToken, getPrismaServiceToken } from './ports/tokens.js';
export {
  PRISMA_ADMIN_FIELDS,
  PRISMA_BASE_ENTITY_FIELDS,
  PRISMA_DELETABLE_FIELDS,
  PRISMA_MANAGER_FIELDS,
  PRISMA_UPDATABLE_ADMIN_FIELDS,
  PRISMA_UPDATABLE_FIELDS,
  PRISMA_UPDATABLE_MANAGER_FIELDS,
  prismaArchivableFields,
  prismaEntityModel,
} from './schema/entity-fragments.js';
export type { PrismaEntityOptions } from './schema/entity-fragments.js';
