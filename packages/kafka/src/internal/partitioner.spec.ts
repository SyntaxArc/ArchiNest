import { KafkaConfigSection } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { producerOptions } from './client-options.js';
import { consistentRandomPartitioner } from './partitioner.js';

const partition = (key: string, partitions: number): number => consistentRandomPartitioner(undefined, Buffer.from(key)) % partitions;

describe('consistentRandomPartitioner', () => {
  it.each([
    ['123456789', 0xcbf43926],
    ['a', 0xe8b7be43],
    ['hello', 0x3610a686],
    ['The quick brown fox jumps over the lazy dog', 0x414fa339],
  ])('hashes %s with the unsigned IEEE CRC32 of librdkafka', (key, checksum) => {
    expect(consistentRandomPartitioner(undefined, Buffer.from(key))).toBe(checksum);
  });

  it.each([
    ['123456789', 12, 2],
    ['a', 12, 3],
    ['a', 3, 0],
    ['hello', 6, 4],
  ])('puts key %s of %i partitions on partition %i', (key, partitions, expected) => {
    expect(partition(key, partitions)).toBe(expected);
  });

  it('spreads messages without a key at random', () => {
    for (const key of [undefined, Buffer.alloc(0)]) {
      const seen = new Set(Array.from({ length: 200 }, () => consistentRandomPartitioner(undefined, key) % 4));
      expect([...seen].sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
    }
  });

  it('is the partitioner of every producer', () => {
    expect(producerOptions(new KafkaConfigSection()).partitioner).toBe(consistentRandomPartitioner);
  });
});
