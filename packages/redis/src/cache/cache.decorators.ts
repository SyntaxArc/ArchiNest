import { Inject } from '@nestjs/common';
import { CacheService } from './cache.service.js';

export const CACHE_SERVICE_PROPERTY = '__archinestCacheService';

type AnyArgs = any[];

type KeyParts = unknown;

export interface CacheableOptions<A extends AnyArgs = AnyArgs, R = unknown> {
  namespace?: string;
  key?: (...args: A) => KeyParts;
  ttlSeconds?: number | null | (() => number | null);
  condition?: (...args: A) => boolean;
  unless?: (result: R) => boolean;
  cacheNull?: boolean;
}

export interface CacheEvictOptions<A extends AnyArgs = AnyArgs, R = unknown> {
  namespace?: string;
  key?: (...args: A) => KeyParts;
  resultKey?: (result: R) => KeyParts;
  pattern?: string | ((...args: A) => string);
  allEntries?: boolean;
  beforeInvocation?: boolean;
  condition?: (...args: A) => boolean;
}

interface ServiceHolder {
  [CACHE_SERVICE_PROPERTY]?: CacheService;
}

type Method = (...args: unknown[]) => unknown;

function asParts(value: KeyParts): unknown[] {
  return Array.isArray(value) ? value : [value];
}

function resolveTtl(ttl: CacheableOptions['ttlSeconds']): number | null | undefined {
  return typeof ttl === 'function' ? ttl() : ttl;
}

function defaultNamespace(target: object, propertyKey: string | symbol): string {
  return `${target.constructor.name}.${String(propertyKey)}`;
}

function serviceOf(holder: ServiceHolder, decorator: string, propertyKey: string | symbol): CacheService {
  const service = holder[CACHE_SERVICE_PROPERTY];
  if (service === undefined) {
    throw new Error(`${decorator} on ${String(propertyKey)} found no CacheService; import RedisModule`);
  }
  return service;
}

function wrap(
  decorator: string,
  target: object,
  propertyKey: string | symbol,
  descriptor: PropertyDescriptor,
  build: (original: Method, name: string | symbol) => (this: ServiceHolder, ...args: unknown[]) => Promise<unknown>,
): PropertyDescriptor {
  const original = descriptor.value as unknown;
  if (typeof original !== 'function') {
    throw new TypeError(`${decorator} can only decorate methods, got ${String(propertyKey)}`);
  }
  Inject(CacheService)(target, CACHE_SERVICE_PROPERTY);
  const wrapped = build(original as Method, propertyKey);
  Object.defineProperty(wrapped, 'name', { value: (original as Method).name });
  for (const key of Reflect.getMetadataKeys(original)) {
    Reflect.defineMetadata(key, Reflect.getMetadata(key, original), wrapped);
  }
  descriptor.value = wrapped;
  return descriptor;
}

function keyFor(
  options: { namespace?: string; key?: (...args: AnyArgs) => KeyParts },
  namespace: string,
  args: unknown[],
  service: CacheService,
): string {
  const parts = options.key === undefined ? args : asParts(options.key(...args));
  return service.key(namespace, ...parts);
}

export function Cacheable<A extends AnyArgs = AnyArgs, R = unknown>(options: CacheableOptions<A, R> = {}): MethodDecorator {
  return (target, propertyKey, descriptor) =>
    wrap('@Cacheable()', target, propertyKey, descriptor as PropertyDescriptor, (original, name) => {
      const namespace = options.namespace ?? defaultNamespace(target, name);
      const ttl = resolveTtl(options.ttlSeconds);
      return async function (this: ServiceHolder, ...args: unknown[]): Promise<unknown> {
        if (options.condition !== undefined && !options.condition(...(args as A))) {
          return original.apply(this, args);
        }
        const service = serviceOf(this, '@Cacheable()', name);
        const key = keyFor(options as never, namespace, args, service);
        return service.getOrSet(key, () => original.apply(this, args) as Promise<unknown>, {
          ttlSeconds: ttl,
          cacheNull: options.cacheNull,
          shouldCache: options.unless === undefined ? undefined : (value) => !options.unless?.(value as R),
        });
      };
    }) as never;
}

export function CachePut<A extends AnyArgs = AnyArgs, R = unknown>(options: CacheableOptions<A, R> = {}): MethodDecorator {
  return (target, propertyKey, descriptor) =>
    wrap('@CachePut()', target, propertyKey, descriptor as PropertyDescriptor, (original, name) => {
      const namespace = options.namespace ?? defaultNamespace(target, name);
      const ttl = resolveTtl(options.ttlSeconds);
      return async function (this: ServiceHolder, ...args: unknown[]): Promise<unknown> {
        const result = await (original.apply(this, args) as Promise<unknown>);
        if (options.condition !== undefined && !options.condition(...(args as A))) return result;
        if (result === undefined || (result === null && options.cacheNull === false)) return result;
        if (options.unless?.(result as R) === true) return result;
        const service = serviceOf(this, '@CachePut()', name);
        await service.set(keyFor(options as never, namespace, args, service), result, ttl);
        return result;
      };
    }) as never;
}

export function CacheEvict<A extends AnyArgs = AnyArgs, R = unknown>(options: CacheEvictOptions<A, R> = {}): MethodDecorator {
  return (target, propertyKey, descriptor) =>
    wrap('@CacheEvict()', target, propertyKey, descriptor as PropertyDescriptor, (original, name) => {
      const namespace = options.namespace ?? defaultNamespace(target, name);
      const evict = async (holder: ServiceHolder, args: unknown[], outcome?: { result: unknown }): Promise<void> => {
        if (options.condition !== undefined && !options.condition(...(args as A))) return;
        const service = serviceOf(holder, '@CacheEvict()', name);
        if (options.allEntries === true) {
          await service.delete(service.key(namespace));
          await service.deleteByPattern(`${service.key(namespace, '')}*`);
          return;
        }
        if (options.pattern !== undefined) {
          const pattern = typeof options.pattern === 'function' ? options.pattern(...(args as A)) : options.pattern;
          await service.deleteByPattern(pattern);
          return;
        }
        const keys: string[] = [];
        if (options.key !== undefined || options.resultKey === undefined) {
          keys.push(keyFor(options as never, namespace, args, service));
        }
        if (options.resultKey !== undefined && outcome !== undefined) {
          keys.push(service.key(namespace, ...asParts(options.resultKey(outcome.result as R))));
        }
        await service.delete(...keys);
      };
      return async function (this: ServiceHolder, ...args: unknown[]): Promise<unknown> {
        if (options.beforeInvocation === true) {
          await evict(this, args);
          return original.apply(this, args);
        }
        const result = await (original.apply(this, args) as Promise<unknown>);
        await evict(this, args, { result });
        return result;
      };
    }) as never;
}
