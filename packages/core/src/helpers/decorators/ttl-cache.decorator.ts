import { stableStringify } from '../utils/json.utils.js';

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

const STORES = Symbol('archinestTtlCacheStores');

interface CachedFunction {
  (...args: unknown[]): unknown;
  [STORES]: { shared: LruTtlStore; perInstance: WeakMap<object, LruTtlStore>; isPerInstance: boolean };
}

const DEFAULT_TTL_SECONDS = 300;
const DEFAULT_MAX_SIZE = 100;

function argumentKey(args: readonly unknown[]): string | undefined {
  try {
    const typed = args.map((arg) => (typeof arg === 'function' || typeof arg === 'symbol' ? undefined : [typeof arg, arg]));
    if (typed.includes(undefined)) return undefined;
    return stableStringify(typed);
  } catch {
    return undefined;
  }
}

function copyOf<T>(value: T): T {
  return typeof value === 'object' && value !== null ? structuredClone(value) : value;
}

export function TtlCache(options: TtlCacheOptions = {}): MethodDecorator {
  return (_target, propertyKey, descriptor) => {
    const original = descriptor.value as unknown;
    if (typeof original !== 'function') {
      throw new TypeError(`@TtlCache() can only decorate methods, got ${String(propertyKey)}`);
    }
    const ttlSeconds = typeof options.ttlSeconds === 'function' ? options.ttlSeconds() : (options.ttlSeconds ?? DEFAULT_TTL_SECONDS);
    const maxSize = options.maxSize ?? DEFAULT_MAX_SIZE;
    const ttlMs = ttlSeconds * 1000;
    const isPerInstance = options.perInstance === true;
    const shared = new LruTtlStore(ttlMs, maxSize);
    const perInstance = new WeakMap<object, LruTtlStore>();
    const emit = <T>(value: T): T => (options.copyResults === true ? copyOf(value) : value);

    const wrapped = function (this: object, ...args: unknown[]): unknown {
      let store = shared;
      if (isPerInstance) {
        const existing = perInstance.get(this);
        store = existing ?? new LruTtlStore(ttlMs, maxSize);
        if (existing === undefined) perInstance.set(this, store);
      }
      const key = argumentKey(args);
      if (key === undefined) return (original as (...a: unknown[]) => unknown).apply(this, args);
      const hit = store.get(key);
      if (hit !== undefined) {
        return hit.value instanceof Promise ? hit.value.then(emit) : emit(hit.value);
      }
      const result = (original as (...a: unknown[]) => unknown).apply(this, args);
      if (result instanceof Promise) {
        return result.then((resolved: unknown) => {
          store.set(key, Promise.resolve(resolved));
          return emit(resolved);
        });
      }
      store.set(key, result);
      return emit(result);
    } as CachedFunction;

    wrapped[STORES] = { shared, perInstance, isPerInstance };
    Object.defineProperty(wrapped, 'name', { value: (original as { name: string }).name });
    for (const key of Reflect.getMetadataKeys(original)) {
      Reflect.defineMetadata(key, Reflect.getMetadata(key, original), wrapped);
    }
    descriptor.value = wrapped as typeof descriptor.value;
    return descriptor;
  };
}

export function clearTtlCache(owner: object, method: string | symbol): void {
  const candidate = (owner as Record<string | symbol, unknown>)[method];
  if (typeof candidate !== 'function' || !(STORES in candidate)) {
    throw new TypeError(`${String(method)} is not decorated with @TtlCache()`);
  }
  const stores = (candidate as CachedFunction)[STORES];
  if (!stores.isPerInstance) {
    stores.shared.clear();
    return;
  }
  stores.perInstance.get(owner)?.clear();
}

export function ttlCacheSize(owner: object, method: string | symbol): number {
  const candidate = (owner as Record<string | symbol, unknown>)[method];
  if (typeof candidate !== 'function' || !(STORES in candidate)) {
    throw new TypeError(`${String(method)} is not decorated with @TtlCache()`);
  }
  const stores = (candidate as CachedFunction)[STORES];
  return stores.isPerInstance ? (stores.perInstance.get(owner)?.size ?? 0) : stores.shared.size;
}
