import { createHash } from 'node:crypto';

const MAX_ENTRIES = 1024;

export class TokenLookupCache<T> {
  private readonly entries = new Map<string, { expiresAt: number; value: T }>();

  constructor(private readonly now: () => number = () => performance.now()) {}

  async lookup(token: string, ttlSeconds: number, fetch: () => Promise<T>, keep: (value: T) => boolean = () => true): Promise<T> {
    if (ttlSeconds <= 0) return fetch();
    const key = createHash('sha256').update(token).digest('hex');
    const hit = this.entries.get(key);
    if (hit !== undefined && hit.expiresAt > this.now()) return hit.value;
    this.entries.delete(key);
    const value = await fetch();
    if (!keep(value)) return value;
    if (this.entries.size >= MAX_ENTRIES) {
      const oldest = this.entries.keys().next();
      if (oldest.done !== true) this.entries.delete(oldest.value);
    }
    this.entries.set(key, { expiresAt: this.now() + ttlSeconds * 1000, value });
    return value;
  }
}
