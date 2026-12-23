const TRANSACTIONAL = 1 << 4;
const CONTROL = 1 << 5;

export interface FilterableBatch {
  firstOffset: bigint;
  attributes: number;
  producerId: bigint;
}

export interface AbortedTransaction {
  producerId: bigint;
  firstOffset: bigint;
}

export function committedBatches<T extends FilterableBatch>(
  batches: readonly T[],
  aborted: readonly AbortedTransaction[],
  readCommitted: boolean,
): T[] {
  const upcoming = [...aborted].sort((a, b) => (a.firstOffset < b.firstOffset ? -1 : 1));
  const open = new Set<bigint>();
  return batches.filter((batch) => {
    while (upcoming[0] !== undefined && upcoming[0].firstOffset <= batch.firstOffset) {
      open.add(upcoming[0].producerId);
      upcoming.shift();
    }
    if ((batch.attributes & CONTROL) !== 0) {
      open.delete(batch.producerId);
      return false;
    }
    return !(readCommitted && (batch.attributes & TRANSACTIONAL) !== 0 && open.has(batch.producerId));
  });
}
