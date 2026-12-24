import type { PostgresConfigSection } from '@archinest/core';
import { PrismaPg } from '@prisma/adapter-pg';
import type { PrismaClientLike } from '../ports/prisma-client.port.js';
import { buildPostgresPoolConfig } from './pool-config.js';

export type PrismaClientSource<TClient extends PrismaClientLike = PrismaClientLike> =
  | TClient
  | (new (options: never) => TClient)
  | ((adapter: PrismaPg) => TClient);

type ClientClass<TClient> = new (options: object) => TClient;

function isClientClass(source: object): boolean {
  return typeof (source as { prototype?: { $connect?: unknown } }).prototype?.$connect === 'function';
}

export function createPrismaClient<TClient extends PrismaClientLike>(
  source: PrismaClientSource<TClient>,
  section: PostgresConfigSection,
): TClient {
  if (typeof source !== 'function') return source;
  const pool = buildPostgresPoolConfig(section) as ConstructorParameters<typeof PrismaPg>[0];
  const adapter = new PrismaPg(pool, { schema: section.SCHEMA });
  if (!isClientClass(source)) return (source as (adapter: PrismaPg) => TClient)(adapter);
  const log = section.ECHO ? { log: ['query', 'info', 'warn', 'error'] } : {};
  return new (source as ClientClass<TClient>)({ adapter, ...log });
}
