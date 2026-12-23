import { isDefaultDatabase } from '@archinest/core';
import { PostgresAdapter } from '../adapters/postgres.adapter.js';
import { PrismaService } from '../adapters/prisma.service.js';
import { PrismaClientRef } from './prisma-client.port.js';

export function getPostgresAdapterToken(name?: string): typeof PostgresAdapter | string {
  return isDefaultDatabase(name) ? PostgresAdapter : `ArchiNestPostgresAdapter:${name}`;
}

export function getPrismaServiceToken(name?: string): typeof PrismaService | string {
  return isDefaultDatabase(name) ? PrismaService : `ArchiNestPrismaService:${name}`;
}

export function getPrismaClientToken(name?: string): typeof PrismaClientRef | string {
  return isDefaultDatabase(name) ? PrismaClientRef : `ArchiNestPrismaClient:${name}`;
}
