import { createHash } from 'node:crypto';
import { KeycloakConfigSection } from '@archinest/core';
import { Injectable } from '@nestjs/common';

const MAX_ENTRIES = 1024;

@Injectable()
export class KeycloakRemoteCache {
  private readonly entries = new Map<string, { expiresAt: number; value: unknown }>();

  constructor(private readonly config: KeycloakConfigSection) {}

  async lookup<T>(operation: string, token: string, fetch: () => Promise<T>, keep: (value: T) => boolean): Promise<T> {
    const ttl = this.config.REMOTE_CACHE_TTL_SECONDS;
    if (ttl <= 0) return fetch();
    const key = `${operation}:${createHash('sha256').update(token).digest('hex')}`;
    const entry = this.entries.get(key);
    if (entry !== undefined && Date.now() < entry.expiresAt) return entry.value as T;
    this.entries.delete(key);
    const value = await fetch();
    if (keep(value)) this.store(key, value, ttl);
    return value;
  }

  clear(): void {
    this.entries.clear();
  }

  private store(key: string, value: unknown, ttlSeconds: number): void {
    while (this.entries.size >= MAX_ENTRIES) {
      const [oldest] = this.entries.keys();
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    this.entries.set(key, { expiresAt: Date.now() + ttlSeconds * 1000, value });
  }
}
