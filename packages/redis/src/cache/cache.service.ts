import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { CacheError } from '@archinest/core';
import { toCacheError } from '../internal/error-mapping.js';
import { RedisPort } from '../ports/redis.port.js';
import { buildCacheKey } from './cache-key.js';
import type { CacheKeyOptions } from './cache-key.js';

export interface CacheSerializer {
  serialize(value: unknown): string;
  deserialize(text: string): unknown;
}

export const jsonSerializer: CacheSerializer = {
  serialize: (value) => JSON.stringify(value),
  deserialize: (text) => JSON.parse(text) as unknown,
};

export interface CacheServiceOptions {
  keyPrefix?: string;
  defaultTtlSeconds?: number | null;
  ttlJitterRatio?: number;
  failOpen?: boolean;
  serializer?: CacheSerializer;
  keys?: CacheKeyOptions;
}

export interface GetOrSetOptions<T> {
  ttlSeconds?: number | null;
  cacheNull?: boolean;
  shouldCache?: (value: T) => boolean;
}

export const CACHE_OPTIONS = Symbol('ARCHINEST_REDIS_CACHE_OPTIONS');

const DEFAULT_TTL_SECONDS = 300;
const DELETE_BATCH = 500;

@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name);
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly prefix: string;
  private readonly defaultTtl: number | null;
  private readonly jitter: number;
  private readonly failOpen: boolean;
  private readonly serializer: CacheSerializer;
  private readonly keyOptions: CacheKeyOptions;

  constructor(
    private readonly redis: RedisPort,
    @Optional() @Inject(CACHE_OPTIONS) options: CacheServiceOptions = {},
  ) {
    this.prefix = options.keyPrefix ?? '';
    this.defaultTtl = options.defaultTtlSeconds === undefined ? DEFAULT_TTL_SECONDS : options.defaultTtlSeconds;
    this.jitter = options.ttlJitterRatio ?? 0;
    this.failOpen = options.failOpen ?? true;
    this.serializer = options.serializer ?? jsonSerializer;
    this.keyOptions = options.keys ?? {};
  }

  key(namespace: string, ...parts: unknown[]): string {
    return buildCacheKey(namespace, parts, this.keyOptions);
  }

  private qualified(key: string): string {
    return `${this.prefix}${key}`;
  }

  private ttlFor(ttlSeconds: number | null | undefined): number | null {
    const base = ttlSeconds === undefined ? this.defaultTtl : ttlSeconds;
    if (base === null || base <= 0) return null;
    if (this.jitter <= 0) return base;
    return Math.max(1, Math.round(base * (1 + Math.random() * this.jitter)));
  }

  private tolerate<T>(operation: string, key: string, error: unknown, fallback: T): T {
    const mapped = toCacheError(error);
    if (!this.failOpen) throw mapped;
    this.logger.warn(`Cache ${operation} failed for ${key}, continuing without cache: ${mapped.message}`);
    return fallback;
  }

  async get<T>(key: string): Promise<T | undefined> {
    let raw: string | null;
    try {
      raw = await this.redis.strings.get(this.qualified(key));
    } catch (error) {
      return this.tolerate('get', key, error, undefined);
    }
    if (raw === null) return undefined;
    try {
      return this.serializer.deserialize(raw) as T;
    } catch (error) {
      this.logger.warn(`Cache entry ${key} could not be decoded and is treated as a miss: ${String(error)}`);
      return undefined;
    }
  }

  async set(key: string, value: unknown, ttlSeconds?: number | null): Promise<void> {
    if (value === undefined) return;
    const ttl = this.ttlFor(ttlSeconds);
    try {
      await this.redis.strings.set(this.qualified(key), this.serializer.serialize(value), ttl === null ? {} : { ex: ttl });
    } catch (error) {
      this.tolerate('set', key, error, undefined);
    }
  }

  async getOrSet<T>(key: string, loader: () => Promise<T> | T, options: GetOrSetOptions<T> = {}): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== undefined) return cached;
    const pending = this.inFlight.get(key);
    if (pending !== undefined) return pending as Promise<T>;
    const load = (async (): Promise<T> => {
      const value = await loader();
      const cacheable =
        value !== undefined &&
        (value !== null || options.cacheNull !== false) &&
        (options.shouldCache === undefined || options.shouldCache(value));
      if (cacheable) await this.set(key, value, options.ttlSeconds);
      return value;
    })();
    this.inFlight.set(key, load);
    try {
      return await load;
    } finally {
      this.inFlight.delete(key);
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      return (await this.redis.keys.exists(this.qualified(key))) === 1;
    } catch (error) {
      return this.tolerate('exists', key, error, false);
    }
  }

  async ttl(key: string): Promise<number> {
    try {
      return await this.redis.keys.ttl(this.qualified(key));
    } catch (error) {
      return this.tolerate('ttl', key, error, -2);
    }
  }

  async delete(...keys: string[]): Promise<number> {
    if (keys.length === 0) return 0;
    try {
      return await this.redis.keys.unlink(...keys.map((key) => this.qualified(key)));
    } catch (error) {
      throw toCacheError(error);
    }
  }

  async deleteByPattern(pattern: string): Promise<number> {
    let removed = 0;
    let batch: string[] = [];
    try {
      for await (const key of this.redis.keys.scanIter({ match: this.qualified(pattern), count: DELETE_BATCH })) {
        batch.push(key);
        if (batch.length >= DELETE_BATCH) {
          removed += await this.redis.keys.unlink(...batch);
          batch = [];
        }
      }
      if (batch.length > 0) removed += await this.redis.keys.unlink(...batch);
    } catch (error) {
      throw error instanceof CacheError ? error : toCacheError(error);
    }
    return removed;
  }
}
