interface CachedHoliday {
  isHoliday: boolean;
  expiresAt: Date;
}

export class HolidayCache {
  private readonly entries = new Map<string, CachedHoliday>();

  constructor(public maxSize = 4096) {}

  get size(): number {
    return this.entries.size;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  expiresAt(key: string): Date | undefined {
    return this.entries.get(key)?.expiresAt;
  }

  read(key: string, now: Date): boolean | undefined {
    const entry = this.entries.get(key);
    if (entry === undefined) return undefined;
    if (now < entry.expiresAt) return entry.isHoliday;
    this.entries.delete(key);
    return undefined;
  }

  store(key: string, isHoliday: boolean, expiresAt: Date, now: Date): void {
    if (!this.entries.has(key) && this.entries.size >= this.maxSize) {
      for (const [other, entry] of this.entries) {
        if (entry.expiresAt <= now) this.entries.delete(other);
      }
      while (this.entries.size >= this.maxSize) {
        this.entries.delete(this.entries.keys().next().value as string);
      }
    }
    this.entries.set(key, { isHoliday, expiresAt });
  }

  clear(): void {
    this.entries.clear();
  }
}
