import { CacheError } from '@archinest/core';
import type { RedisConnection } from '../../internal/connection.js';
import { guarded } from '../../internal/error-mapping.js';
import { decode, pairs } from '../search/search-replies.js';

export async function backupCommand(connection: RedisConnection, subcommand: string): Promise<unknown> {
  if (connection.isCluster) {
    throw new CacheError({ reason: 'node backups are not available in cluster mode', command: `BACKUP ${subcommand}` });
  }
  return guarded(() => connection.writer.call('BACKUP', subcommand));
}

export function backupStatusReply(reply: unknown): Record<string, unknown> {
  return Object.fromEntries(pairs(reply).map(([name, value]) => [name, decode(value)]));
}
