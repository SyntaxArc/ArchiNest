import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ResourceLockedError } from '@archinest/core';
import { describeError } from '../internal/error-mapping.js';
import { RedisPort } from '../ports/redis.port.js';

export interface DistributedLockOptions {
  keyPrefix?: string;
  defaultTtlMs?: number;
  retryDelayMs?: number;
  retryJitterMs?: number;
}

export interface AcquireOptions {
  ttlMs?: number;
  waitMs?: number;
  retryDelayMs?: number;
}

export const LOCK_OPTIONS = Symbol('ARCHINEST_REDIS_LOCK_OPTIONS');

const DEFAULT_TTL_MS = 30_000;
const DEFAULT_RETRY_DELAY_MS = 50;
const DEFAULT_RETRY_JITTER_MS = 25;

export class LockHandle {
  private released = false;

  constructor(
    private readonly redis: RedisPort,
    readonly key: string,
    readonly token: string,
    readonly ttlMs: number,
  ) {}

  get isReleased(): boolean {
    return this.released;
  }

  async isHeld(): Promise<boolean> {
    return !this.released && (await this.redis.strings.get(this.key)) === this.token;
  }

  async extend(ttlMs: number = this.ttlMs): Promise<boolean> {
    if (this.released) return false;
    return this.redis.keys.pexpireIfEquals(this.key, this.token, ttlMs);
  }

  async release(): Promise<boolean> {
    if (this.released) return false;
    this.released = true;
    return this.redis.keys.deleteIfEquals(this.key, this.token);
  }
}

function pause(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

@Injectable()
export class DistributedLock {
  private readonly logger = new Logger(DistributedLock.name);
  private readonly prefix: string;
  private readonly defaultTtlMs: number;
  private readonly retryDelayMs: number;
  private readonly retryJitterMs: number;

  constructor(
    private readonly redis: RedisPort,
    @Optional() @Inject(LOCK_OPTIONS) options: DistributedLockOptions = {},
  ) {
    this.prefix = options.keyPrefix ?? 'lock:';
    this.defaultTtlMs = options.defaultTtlMs ?? DEFAULT_TTL_MS;
    this.retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    this.retryJitterMs = options.retryJitterMs ?? DEFAULT_RETRY_JITTER_MS;
  }

  async tryAcquire(name: string, options: AcquireOptions = {}): Promise<LockHandle | null> {
    const key = `${this.prefix}${name}`;
    const ttlMs = options.ttlMs ?? this.defaultTtlMs;
    const waitMs = options.waitMs ?? 0;
    const delayMs = options.retryDelayMs ?? this.retryDelayMs;
    const token = randomUUID();
    const deadline = Date.now() + waitMs;
    for (;;) {
      if (await this.redis.strings.set(key, token, { nx: true, px: ttlMs })) {
        return new LockHandle(this.redis, key, token, ttlMs);
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) return null;
      await pause(Math.min(remaining, delayMs + Math.random() * this.retryJitterMs));
    }
  }

  async acquire(name: string, options: AcquireOptions = {}): Promise<LockHandle> {
    const handle = await this.tryAcquire(name, options);
    if (handle === null) {
      throw new ResourceLockedError({ lock: name, waitMs: options.waitMs ?? 0 });
    }
    return handle;
  }

  async withLock<T>(name: string, work: (handle: LockHandle) => Promise<T> | T, options: AcquireOptions = {}): Promise<T> {
    const handle = await this.acquire(name, options);
    let outcome: T;
    try {
      outcome = await work(handle);
    } catch (error) {
      await this.releaseQuietly(handle, name);
      throw error;
    }
    await this.releaseQuietly(handle, name);
    return outcome;
  }

  private async releaseQuietly(handle: LockHandle, name: string): Promise<void> {
    try {
      await handle.release();
    } catch (error) {
      this.logger.warn(`Lock ${name} could not be released and will expire on its own: ${describeError(error)}`);
    }
  }
}
