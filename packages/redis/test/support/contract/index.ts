import { beforeEach, describe } from 'vitest';
import type { RedisPort } from '../../../src/index.js';
import { describeClusterContract } from './cluster.contract.js';
import { describeConnectionContract } from './connection.contract.js';
import { describeNewCommandContract } from './expiry-and-moves.contract.js';
import { describeHashesContract } from './hashes.contract.js';
import { describeKeysContract } from './keys.contract.js';
import { describeListsContract } from './lists.contract.js';
import { describePubsubContract } from './pubsub.contract.js';
import { describeSetsContract } from './sets.contract.js';
import { describeSortedSetsContract } from './sorted-sets.contract.js';
import { describeStringsContract } from './strings.contract.js';

export interface ContractTarget {
  port: RedisPort;
}

export function describePortContract(label: string, target: () => ContractTarget): void {
  describe(`RedisPort contract: ${label}`, () => {
    let redis: RedisPort;

    beforeEach(async () => {
      redis = target().port;
      await redis.flushDb();
    });

    const current = (): RedisPort => redis;

    describeKeysContract(current);
    describeStringsContract(current);
    describeHashesContract(current);
    describeListsContract(current);
    describeSetsContract(current);
    describeSortedSetsContract(current);
    describePubsubContract(current);
    describeClusterContract(current);
    describeConnectionContract(current);
    describeNewCommandContract(current);
  });
}
