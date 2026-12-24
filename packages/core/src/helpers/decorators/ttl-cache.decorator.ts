import { argumentsKey } from './cache-key.js';
import { copyMetadata } from './metadata.js';

export interface TtlCacheOptions {
  ttlSeconds?: number | (() => number);
  maxSize?: number;
  perInstance?: boolean;
  copyResults?: boolean;
}

interface Entry {
  value: unknown;
  expiresAt: number;
}

class LruTtlStore {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxSize: number,
  ) {}

  get(key: string): Entry | undefined {
    const entry = this.entries.get(key);
    if (entry === undefined) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry;
  }

  set(key: string, value: unknown): void {
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: Date.now() + this.ttlMs });
    while (this.entries.size > this.maxSize) {
      const oldest = this.entries.keys().next().value as string;
      this.entries.delete(oldest);
    }
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

interface CacheStores {
  shared: LruTtlStore;
  perInstance: WeakMap<object, LruTtlStore>;
  isPerInstance: boolean;
}

type AnyFunction = (this: unknown, ...args: unknown[]) => unknown;

const STORES = Symbol('archinestTtlCacheStores');

export interface TtlCacheControls {
  clearCache(): void;
  readonly cacheSize: number;
}

const DEFAULT_TTL_SECONDS = 300;
const DEFAULT_MAX_SIZE = 100;

function copyOf<T>(value: T): T {
  return typeof value === 'object' && value !== null ? structuredClone(value) : value;
}

function cached(original: AnyFunction, options: TtlCacheOptions): AnyFunction & { [STORES]: CacheStores } {
  const ttlSeconds = typeof options.ttlSeconds === 'function' ? options.ttlSeconds() : (options.ttlSeconds ?? DEFAULT_TTL_SECONDS);
  const newStore = (): LruTtlStore => new LruTtlStore(ttlSeconds * 1000, options.maxSize ?? DEFAULT_MAX_SIZE);
  const stores: CacheStores = { shared: newStore(), perInstance: new WeakMap(), isPerInstance: options.perInstance === true };
  const emit = <T>(value: T): T => (options.copyResults === true ? copyOf(value) : value);
  const storeFor = (instance: unknown): LruTtlStore => {
    if (!stores.isPerInstance || typeof instance !== 'object' || instance === null) return stores.shared;
    const existing = stores.perInstance.get(instance);
    if (existing !== undefined) return existing;
    const created = newStore();
    stores.perInstance.set(instance, created);
    return created;
  };

  const wrapped = function (this: unknown, ...args: unknown[]): unknown {
    const key = argumentsKey(args);
    if (key === undefined) return original.apply(this, args);
    const store = storeFor(this);
    const hit = store.get(key);
    if (hit !== undefined) return hit.value instanceof Promise ? hit.value.then(emit) : emit(hit.value);
    const result = original.apply(this, args);
    if (result instanceof Promise) {
      return result.then((resolved: unknown) => {
        store.set(key, Promise.resolve(resolved));
        return emit(resolved);
      });
    }
    store.set(key, result);
    return emit(result);
  };
  return Object.assign(copyMetadata(original, wrapped), { [STORES]: stores });
}

export function TtlCache(options: TtlCacheOptions = {}): MethodDecorator {
  return (_target, propertyKey, descriptor) => {
    const original = descriptor.value as unknown;
    if (typeof original !== 'function') {
      throw new TypeError(`@TtlCache() can only decorate methods, got ${String(propertyKey)}`);
    }
    descriptor.value = cached(original as AnyFunction, options) as typeof descriptor.value;
    return descriptor;
  };
}

export function ttlCache<Args extends unknown[], Result>(
  original: (...args: Args) => Result,
  options: Omit<TtlCacheOptions, 'perInstance'> = {},
): ((...args: Args) => Result) & TtlCacheControls {
  const wrapped = cached(original as AnyFunction, options);
  const { shared } = wrapped[STORES];
  Object.defineProperties(wrapped, {
    clearCache: { value: () => shared.clear() },
    cacheSize: { get: () => shared.size },
  });
  return wrapped as unknown as ((...args: Args) => Result) & TtlCacheControls;
}

function storesOf(owner: object, method: string | symbol): CacheStores {
  const candidate = (owner as Record<string | symbol, unknown>)[method];
  if (typeof candidate !== 'function' || !(STORES in candidate)) {
    throw new TypeError(`${String(method)} is not decorated with @TtlCache()`);
  }
  return candidate[STORES] as CacheStores;
}

export function clearTtlCache(owner: object, method: string | symbol): void {
  const stores = storesOf(owner, method);
  (stores.isPerInstance ? stores.perInstance.get(owner) : stores.shared)?.clear();
}

export function ttlCacheSize(owner: object, method: string | symbol): number {
  const stores = storesOf(owner, method);
  return (stores.isPerInstance ? stores.perInstance.get(owner) : stores.shared)?.size ?? 0;
}
