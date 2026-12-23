import { describe, expect, it } from 'vitest';
import { committedBatches } from './record-filter.js';

const plain = { firstOffset: 0n, attributes: 0, producerId: -1n };
const aborted = { firstOffset: 1n, attributes: 16, producerId: 7n };
const marker = { firstOffset: 2n, attributes: 48, producerId: 7n };
const committed = { firstOffset: 3n, attributes: 16, producerId: 7n };
const batches = [plain, aborted, marker, committed];
const transactions = [{ producerId: 7n, firstOffset: 1n }];

describe('committedBatches', () => {
  it('drops markers and aborted batches for a read committed consumer', () => {
    expect(committedBatches(batches, transactions, true)).toEqual([plain, committed]);
  });

  it('keeps aborted batches but not markers for a read uncommitted consumer', () => {
    expect(committedBatches(batches, transactions, false)).toEqual([plain, aborted, committed]);
  });
});
