interface Entry {
  value: unknown;
  keys: string[];
}

export interface PendingRead {
  keys: string[];
  stale: boolean;
}

export class ReplyCache {
  private readonly entries = new Map<string, Entry>();
  private readonly byKey = new Map<string, Set<string>>();
  private readonly pending = new Set<PendingRead>();

  constructor(private readonly maxSize: number) {}

  get size(): number {
    return this.entries.size;
  }

  get(id: string): { value: unknown } | undefined {
    const entry = this.entries.get(id);
    if (entry === undefined) return undefined;
    this.entries.delete(id);
    this.entries.set(id, entry);
    return { value: structuredClone(entry.value) };
  }

  begin(keys: string[]): PendingRead {
    const read = { keys, stale: false };
    this.pending.add(read);
    return read;
  }

  complete(read: PendingRead, id: string, value: unknown): void {
    this.pending.delete(read);
    if (read.stale) return;
    this.remove(id);
    this.entries.set(id, { value: structuredClone(value), keys: read.keys });
    for (const key of read.keys) {
      const ids = this.byKey.get(key) ?? new Set<string>();
      this.byKey.set(key, ids.add(id));
    }
    const oldest = this.entries.keys().next().value;
    if (this.entries.size > this.maxSize && oldest !== undefined) this.remove(oldest);
  }

  abandon(read: PendingRead): void {
    this.pending.delete(read);
  }

  invalidate(keys: readonly string[]): void {
    for (const read of this.pending) {
      if (read.keys.some((key) => keys.includes(key))) read.stale = true;
    }
    for (const key of keys) {
      for (const id of [...(this.byKey.get(key) ?? [])]) this.remove(id);
    }
  }

  clear(): void {
    for (const read of this.pending) read.stale = true;
    this.entries.clear();
    this.byKey.clear();
  }

  private remove(id: string): void {
    const entry = this.entries.get(id);
    if (entry === undefined) return;
    this.entries.delete(id);
    for (const key of entry.keys) {
      const ids = this.byKey.get(key);
      ids?.delete(id);
      if (ids?.size === 0) this.byKey.delete(key);
    }
  }
}
