export class PreparedCache<T> {
  private readonly entries = new Map<string, { value: Promise<T>; expiresAt: number }>();

  constructor(
    private readonly size: number,
    private readonly ttlSeconds: number,
  ) {}

  get(key: string, load: () => Promise<T>): Promise<T> {
    const found = this.entries.get(key);
    this.entries.delete(key);
    if (found !== undefined && found.expiresAt > Date.now()) {
      this.entries.set(key, found);
      return found.value;
    }
    const value = load();
    this.entries.set(key, { value, expiresAt: Date.now() + this.ttlSeconds * 1000 });
    value.catch(() => {
      if (this.entries.get(key)?.value === value) this.entries.delete(key);
    });
    const oldest = this.entries.keys().next();
    if (this.entries.size > this.size && oldest.done !== true) this.entries.delete(oldest.value);
    return value;
  }
}
