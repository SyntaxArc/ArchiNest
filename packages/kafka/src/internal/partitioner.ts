import { randomInt } from 'node:crypto';
import { crc32 } from 'node:zlib';

const RANDOM_RANGE = 2 ** 31;

export function consistentRandomPartitioner(_message: unknown, key: Buffer | undefined): number {
  return key === undefined || key.length === 0 ? randomInt(RANDOM_RANGE) : crc32(key);
}
